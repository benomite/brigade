// A ticket's worktree that git can no longer read (its folder is there, its git entry is gone) is repaired before use
// (#5001), never removed with `-B` onto the published branch: that would leave a local commit on no branch. The repair
// starts from the local branch when it holds unpublished commits, keeps the files the broken folder held, and writes each
// step in `<state>/repairs/<n>.json`, so a restart resumes it. Both branches moved: nothing is overwritten, the ticket parks.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { copyInside } from "./copy-inside.ts";
import { plain } from "./worktree-git.ts";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { addTicketWorktree } from "./station/closed-worktrees.ts";

const MIN_REPORT = 40; // under this many characters, a cook's last message is not a report
type Step = "saved" | "added" | "restored";
// `from`: the local commit the broken folder was on. `restore`: the new worktree starts from that very commit, so the folder's
// files can go back on it; on any other commit they would silently undo newer work (#5016).
type Repair = { branch: string; aside: string; step: Step; report: string | null; from: string; restore?: boolean };
type Context = {
  dir: string; clone: string; git: Git; act: Gestures; log: (line: string) => void;
  deliver: (issue: Issue, worktree: string, base: string, report: string) => Promise<void>;
  toCook: (issue: Issue, reason: string) => Promise<void>;
};
// What the caller does next: `ok` goes on, `handled` means the repair delivered, sent back or parked the ticket.
export type Repaired = "ok" | "handled";

const shaOf = (git: Git, clone: string, ref: string) => git(clone, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then((out) => out.trim(), () => "");
const isAncestor = (git: Git, clone: string, one: string, two: string) => git(clone, ["merge-base", "--is-ancestor", one, two]).then(() => true, () => false);

// A folder is the ticket's own checkout only when git's top level is that folder: a worktree whose entry is gone, inside
// another repository, is read as that repository (its HEAD, its clean state), and says nothing about the cook's work (#5002).
export async function ownCheckout(git: Git, wt: string): Promise<boolean> {
  try { return realpathSync((await git(wt, ["rev-parse", "--show-toplevel"])).trim()) === realpathSync(wt); } catch { return false; }
}

// The local commit of `branch` that exists nowhere else (not on its published branch, nor on the target), or "".
async function unpublished(git: Git, clone: string, branch: string, target: string): Promise<string> {
  const local = await shaOf(git, clone, `refs/heads/${branch}`), remote = await shaOf(git, clone, `refs/remotes/origin/${branch}`);
  if (local === "") return "";
  if (remote === "") return (await isAncestor(git, clone, local, `origin/${target}`)) ? "" : local;
  return local !== remote && (await isAncestor(git, clone, remote, local)) ? local : "";
}

// A refusal "the cook delivered nothing" is the cook's only when its worktree is sound: broken, with unpublished work on its
// local branch, the work is merely not seen, and the refusal must not count (#5002).
export async function lostWork(git: Git, clone: string, wt: string, branch: string, target: string): Promise<boolean> {
  return !(await ownCheckout(git, wt)) && (await unpublished(git, clone, branch, target)) !== "";
}

// A review sees exactly the published delivery, but a local commit not yet published is never dropped by the reset (#5053):
// it is published when it follows the published branch; when both branches moved, nothing is touched and both commits are returned.
export async function resetToPublished(git: Git, wt: string, branch: string): Promise<{ local: string; remote: string } | null> {
  const remote = `origin/${branch}`;
  const extra = (await git(wt, ["rev-list", "--count", `${remote}..HEAD`])).trim();
  if (extra !== "0") {
    if (!(await isAncestor(git, wt, remote, "HEAD"))) return { local: (await git(wt, ["rev-parse", "HEAD"])).trim(), remote: (await git(wt, ["rev-parse", remote])).trim() };
    await git(wt, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
  }
  await git(wt, ["reset", "--hard", "--quiet", remote]);
  return null;
}

// Is `path` a folder in the same one as `wt`, links resolved?
const beside = (path: string, wt: string): boolean => { try { return realpathSync.native(dirname(path)) === realpathSync.native(dirname(wt)); } catch { return false; } };

export function worktreeRepair({ dir, clone, git, act, log, deliver, toCook }: Context) {
  mkdirSync(dir, { recursive: true });
  const file = (issue: number) => join(dir, `${issue}.json`);
  const save = (issue: number, repair: Repair) => writeFileSync(file(issue), JSON.stringify(repair));
  const read = (issue: number): Repair | null => { try { return JSON.parse(readFileSync(file(issue), "utf8")) as Repair; } catch { return null; } };
  const readable = (wt: string) => git(wt, ["status", "--porcelain"]).then(() => ownCheckout(git, wt), () => false);
  const sha = (ref: string) => shaOf(git, clone, ref);
  const ancestor = (one: string, two: string) => isAncestor(git, clone, one, two);

  // A new worktree on `branch`: from the local branch when it is ahead of the published one, else from the published
  // one (or the target for a branch never pushed). Never `git worktree prune`, never a `remove` of a folder that exists:
  // `addTicketWorktree` removes only this worktree's own entry when its folder is gone, and takes a branch checked out
  // in a folder that exists elsewhere without touching that folder (#4999).
  async function add(wt: string, branch: string, target: string) {
    const entries = join(resolve(clone, (await git(clone, ["rev-parse", "--git-common-dir"])).trim()), "worktrees"), own = basename(wt);
    const forget = (left: (name: string) => boolean) => { for (const name of existsSync(entries) ? readdirSync(entries) : []) if (left(name)) rmSync(join(entries, name), { recursive: true, force: true }); };
    // Its folder is gone: an entry left under its name, even locked or naming another folder, would keep the branch (#5078).
    forget((name) => name.startsWith(own) && /^\d*$/.test(name.slice(own.length)));
    const listed = await git(clone, ["worktree", "list", "--porcelain"]);
    for (const block of listed.split("\n\n")) {
      const path = /^worktree (.+)$/m.exec(block)?.[1];
      if (path !== undefined && path !== wt && beside(path, wt) && block.split("\n").includes(`branch refs/heads/${branch}`)) await git(clone, ["worktree", "remove", "--force", path]).catch(() => "");
    }
    // Anywhere else, the folder an entry names is never removed: only the entry is, so that the branch is free.
    forget((name) => { try { return plain(join(entries, name, "HEAD")) === `ref: refs/heads/${branch}`; } catch { return false; } });
    const local = await unpublished(git, clone, branch, target);
    if (local !== "") return addTicketWorktree(git, clone, wt, branch, local);
    const published = (await git(clone, ["ls-remote", "--heads", "origin", branch])).trim() !== "";
    return addTicketWorktree(git, clone, wt, branch, published ? `origin/${branch}` : `origin/${target}`);
  }

  // The regular files of `aside` equal to the commit the broken folder was on (`from`): they are not copied, so a file the
  // new worktree took from a moved remote or target is never reverted to its old content. Links are never read through.
  async function unchangedFiles(aside: string, from: string | undefined): Promise<Set<string>> {
    const known = new Map<string, string>();
    if (from !== undefined && from !== "") for (const line of (await git(clone, ["ls-tree", "-r", from])).split("\n")) { const m = /^\d+ blob (\w+)\t(.+)$/.exec(line); if (m !== null) known.set(m[2] as string, m[1] as string); }
    const files = (readdirSync(aside, { recursive: true, withFileTypes: true }) as { name: string; parentPath: string; isFile: () => boolean }[])
      .filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name).slice(aside.length + 1))
      .filter((path) => !path.split("/").some((part) => part === "node_modules" || part === ".git"));
    const same = new Set<string>();
    for (const path of files) if (known.get(path) === (await git(clone, ["hash-object", "--", join(aside, path)])).trim()) same.add(path);
    return same;
  }

  async function park(issue: number, wt: string, aside: string, local: string, remote: string, branch: string) {
    await act.labels(issue, [LABELS.parked], [LABELS.taken, LABELS.inPass]);
    await act.comment(issue, `Parked for the supervisor: the worktree of this ticket is broken, and the local branch \`${branch}\` (commit ${local}) and the published one (commit ${remote}) have both moved. Nothing was overwritten: both commits are kept, and the broken folder stays at \`${aside}\`. Choose which one the ticket continues from.`);
    log(`#${issue} parked for the supervisor: its worktree is broken and ${branch} moved both locally (${local}) and on the remote (${remote})`);
  }

  return {
    // The reset of a review: when it would drop a local commit because the published branch moved too, the ticket parks.
    resetForReview: async (number: number, wt: string, branch: string): Promise<Repaired> => {
      const moved = await resetToPublished(git, wt, branch);
      if (moved === null) return "ok";
      await act.labels(number, [LABELS.parked], [LABELS.taken, LABELS.inPass]);
      await act.comment(number, `Parked for the supervisor: the local branch \`${branch}\` (commit ${moved.local}) holds work that is not published, and the published one (commit ${moved.remote}) has moved too. Nothing was overwritten: both commits are kept. Choose which one the ticket continues from.`);
      log(`#${number} parked for the supervisor: ${branch} moved both locally (${moved.local}) and on the remote (${moved.remote})`);
      return "handled";
    },
    // Checks that git reads `wt` and repairs it when not. `finished` is given at the end of a cook (its issue, base and
    // report); without it a cook is launched next.
    ensure: async (number: number, wt: string, branch: string, target: string, finished?: { issue: Issue; base: string; report: string }): Promise<Repaired> => {
      let repair = read(number);
      if (repair === null) {
        if (!existsSync(wt)) return add(wt, branch, target).then(() => "ok" as const);
        if (await readable(wt)) return "ok";
        const aside = `${wt}.broken`, local = await sha(`refs/heads/${branch}`), remote = await sha(`refs/remotes/origin/${branch}`);
        if (local !== "" && remote !== "" && !(await ancestor(local, remote)) && !(await ancestor(remote, local))) {
          await park(number, wt, aside, local, remote, branch);
          return "handled";
        }
        const from = local !== "" ? local : remote !== "" ? remote : await sha(`origin/${target}`);
        repair = { branch, aside, step: "saved", from, report: finished?.report ?? null };
        save(number, repair);
        log(`#${number} its worktree is broken, repaired from ${local === "" ? `origin/${target}` : `the local ${branch}`}`);
      }
      if (finished !== undefined && repair.report === null) save(number, repair = { ...repair, report: finished.report });
      const { aside } = repair;
      if (existsSync(wt) && !existsSync(aside) && !(await readable(wt))) renameSync(wt, aside);
      if (repair.step === "saved") {
        if (!existsSync(wt)) await add(wt, branch, target);
        const started = (await git(wt, ["rev-parse", "HEAD"])).trim();
        save(number, repair = { ...repair, step: "added", restore: started === repair.from });
      }
      if (repair.step === "added") {
        // What the broken folder held, committed on the branch (the ignored files stay out).
        if (repair.restore && existsSync(aside)) copyInside(aside, wt, ["node_modules", ".git"], await unchangedFiles(aside, repair.from));
        await git(wt, ["add", "-A"]);
        if ((await git(wt, ["diff", "--cached", "--name-only"])).trim() !== "") await git(wt, ["commit", "--quiet", "--no-verify", "-m", `#${number} — work left uncommitted in the broken worktree`]);
        save(number, repair = { ...repair, step: "restored" });
      }
      if (repair.restore) rmSync(aside, { recursive: true, force: true });
      else if (existsSync(aside)) {
        const keptAt = `${aside}-${Date.now()}`;
        renameSync(aside, keptAt);
        await act.comment(number, `The kitchen repaired this ticket's worktree, but its branch had moved since: the files of the broken folder were not put back. They are kept on the station, in \`${basename(keptAt)}\` beside the worktree.`).catch(() => "");
        log(`#${number} the files of its broken worktree are kept in ${keptAt}: its branch had moved`);
      }
      rmSync(file(number), { force: true });
      const report = repair.report ?? "";
      if (finished === undefined && repair.report === null) {
        await act.comment(number, "The kitchen repaired this ticket's worktree from its local branch: every commit is kept. No report of the previous cook was kept: continue from the last commit, and write only the report, unless that commit is incomplete.").catch(() => "");
        return "ok";
      }
      if (finished === undefined) return "ok";
      const head = (await git(wt, ["rev-parse", "HEAD"])).trim(), ahead = (await git(wt, ["rev-list", "--count", `origin/${finished.base}..HEAD`])).trim();
      if (ahead === "0") return "ok";
      if (report.trim().length < MIN_REPORT) {
        await toCook(finished.issue, `its worktree was repaired from its local branch (commit ${head} is kept, nothing is lost), but the cook's report is missing: continue from that commit and write only the report`);
        return "handled";
      }
      await deliver(finished.issue, wt, finished.base, report);
      return "handled";
    },
  };
}
