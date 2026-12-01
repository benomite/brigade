// A ticket's worktree that git can no longer read (its folder is there, its git entry is gone) is repaired before use
// (#5001), never removed with `-B` onto the published branch: that would leave a local commit on no branch. The repair
// starts from the local branch when it holds unpublished commits, keeps the files the broken folder held, and writes each
// step in `<state>/repairs/<n>.json`, so a restart resumes it. Both branches moved: nothing is overwritten, the ticket parks,
// at the start of a repair, when it resumes, whenever a worktree is added, and before a review (#5103).
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { copyInside } from "./copy-inside.ts";
import { plain, unlessTimedOut } from "./worktree-git.ts";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";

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

// Is `path` a folder in the same one as `wt`, links resolved?
const beside = (path: string, wt: string): boolean => { try { return realpathSync.native(dirname(path)) === realpathSync.native(dirname(wt)); } catch { return false; } };

export function worktreeRepair({ dir, clone, git, act, log, deliver, toCook }: Context) {
  mkdirSync(dir, { recursive: true });
  const file = (issue: number) => join(dir, `${issue}.json`);
  const save = (issue: number, repair: Repair) => writeFileSync(file(issue), JSON.stringify(repair));
  const read = (issue: number): Repair | null => { try { return JSON.parse(readFileSync(file(issue), "utf8")) as Repair; } catch { return null; } };
  // A command stopped at its time limit answers nothing: it is thrown, never taken for a broken worktree (#5100).
  const readable = (wt: string) => git(wt, ["status", "--porcelain"]).then(() => true, unlessTimedOut(() => false));
  const sha = (ref: string) => git(clone, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then((out) => out.trim(), unlessTimedOut(() => ""));
  const ancestor = (one: string, two: string) => git(clone, ["merge-base", "--is-ancestor", one, two]).then(() => true, unlessTimedOut(() => false));

  const tree = (ref: string) => git(clone, ["rev-parse", "--verify", "--quiet", `${ref}^{tree}`]).then((out) => out.trim(), unlessTimedOut(() => ""));
  // Does `one` hold work that `other` lacks? Not when it is behind it, nor when merging it into `other` changes nothing: a
  // branch that only took in the same base changes holds nothing of its own. A merge that conflicts holds work.
  const holdsMore = async (one: string, other: string) => {
    if (await ancestor(one, other)) return false;
    if (await ancestor(other, one)) return true;
    const merged = await git(clone, ["merge-tree", "--write-tree", other, one]).then((out) => out.split("\n")[0]?.trim() ?? "", unlessTimedOut(() => ""));
    return merged === "" || merged !== (await tree(other));
  };
  // The local and the published branch, when both hold work the other lacks; null otherwise.
  async function moved(branch: string) {
    const local = await sha(`refs/heads/${branch}`), remote = await sha(`refs/remotes/origin/${branch}`);
    return local !== "" && remote !== "" && (await holdsMore(local, remote)) && (await holdsMore(remote, local)) ? { local, remote } : null;
  }

  async function park(issue: number, reason: string) {
    await act.labels(issue, [LABELS.parked], [LABELS.taken, LABELS.inPass]);
    await act.comment(issue, `Parked for the supervisor: ${reason}`);
    log(`#${issue} parked for the supervisor: ${reason}`);
    return "handled" as const;
  }
  const bothMoved = (issue: number, wt: string, branch: string, { local, remote }: { local: string; remote: string }) => park(issue, `the local branch \`${branch}\` (commit ${local}) and the published one (commit ${remote}) have both moved. Nothing was overwritten: both commits are kept${existsSync(`${wt}.broken`) ? `, and the broken folder of its worktree stays at \`${wt}.broken\`` : ""}. Choose which one the ticket continues from.`);

  // A new worktree on `branch`: from the local branch when it holds work the published one lacks, else from the published
  // one (or the target for a branch never pushed). Both moved: nothing is created. Another worktree on this branch would
  // forbid ours: beside it, its folder and its work are kept and the ticket parks; anywhere else, only its entry is removed.
  async function add(issue: number, wt: string, branch: string, target: string): Promise<Repaired> {
    const both = await moved(branch);
    if (both !== null) return bothMoved(issue, wt, branch, both);
    const entries = join(resolve(clone, (await git(clone, ["rev-parse", "--git-common-dir"])).trim()), "worktrees"), own = basename(wt);
    const forget = (left: (name: string) => boolean) => { for (const name of existsSync(entries) ? readdirSync(entries) : []) if (left(name)) rmSync(join(entries, name), { recursive: true, force: true }); };
    // Its folder is gone: an entry left under its name, even locked or naming another folder, would keep the branch (#5078).
    forget((name) => name.startsWith(own) && /^\d*$/.test(name.slice(own.length)));
    await git(clone, ["worktree", "prune"]);
    const listed = await git(clone, ["worktree", "list", "--porcelain"]);
    for (const block of listed.split("\n\n")) {
      const path = /^worktree (.+)$/m.exec(block)?.[1];
      if (path !== undefined && path !== wt && beside(path, wt) && existsSync(path) && block.split("\n").includes(`branch refs/heads/${branch}`)) {
        return park(issue, `another worktree, \`${basename(path)}\` beside this ticket's, is on its branch \`${branch}\`, so the kitchen cannot add the ticket's own. Nothing was removed: that folder and its work are kept. Commit or move what it holds, then remove it.`);
      }
    }
    // Anywhere else, the folder an entry names is never removed: only the entry is, so that the branch is free.
    forget((name) => { try { return plain(join(entries, name, "HEAD")) === `ref: refs/heads/${branch}`; } catch { return false; } });
    const local = await sha(`refs/heads/${branch}`), remote = await sha(`refs/remotes/origin/${branch}`);
    const fromLocal = local !== "" && (remote === "" ? !(await ancestor(local, `origin/${target}`)) : local !== remote && !(await holdsMore(remote, local)));
    if (fromLocal) await git(clone, ["worktree", "add", "--force", wt, branch]);
    else {
      const published = (await git(clone, ["ls-remote", "--heads", "origin", branch])).trim() !== "";
      await git(clone, ["worktree", "add", "--force", "-B", branch, wt, published ? `origin/${branch}` : `origin/${target}`]);
    }
    return "ok";
  }

  return {
    // Checks that git reads `wt` and repairs it when not. `finished` is given at the end of a cook (its issue, base and
    // report); without it a cook is launched next.
    ensure: async (number: number, wt: string, branch: string, target: string, finished?: { issue: Issue; base: string; report: string }): Promise<Repaired> => {
      let repair = read(number);
      if (repair === null) {
        if (!existsSync(wt)) return add(number, wt, branch, target);
        if (await readable(wt)) return "ok";
        const aside = `${wt}.broken`, local = await sha(`refs/heads/${branch}`), both = await moved(branch);
        if (both !== null) return bothMoved(number, wt, branch, both);
        repair = { branch, aside, step: "saved", report: finished?.report ?? null, from: local };
        save(number, repair);
        log(`#${number} its worktree is broken, repaired from ${local === "" ? `origin/${target}` : `the local ${branch}`}`);
      }
      if (finished !== undefined && repair.report === null) save(number, repair = { ...repair, report: finished.report });
      const { aside } = repair;
      if (existsSync(wt) && !existsSync(aside) && !(await readable(wt))) renameSync(wt, aside);
      if (repair.step === "saved") {
        // A restart may find the branches moved since: the check is made again before the worktree is added.
        if (!existsSync(wt) && (await add(number, wt, branch, target)) === "handled") return "handled";
        const started = (await git(wt, ["rev-parse", "HEAD"])).trim();
        save(number, repair = { ...repair, step: "added", restore: started === repair.from });
      }
      if (repair.step === "added") {
        // What the broken folder held, committed on the branch (the ignored files stay out).
        if (repair.restore && existsSync(aside)) copyInside(aside, wt, ["node_modules", ".git"]);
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
    // Before a review, the worktree goes back to the published delivery: never while the local branch holds work of its own
    // and the published one moved too.
    reset: async (number: number, wt: string, branch: string): Promise<Repaired> => {
      const both = await moved(branch);
      if (both !== null) return bothMoved(number, wt, branch, both);
      await git(wt, ["reset", "--hard", "--quiet", `origin/${branch}`]);
      return "ok";
    },
  };
}
