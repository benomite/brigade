// An open epic's branch takes `main` in while the epic is cooked (#4953), so it never falls far behind. When the base is
// green and has moved since the last look, and at most once an hour per epic, the base is merged into the branch with a
// real merge commit. A conflict pushes nothing and opens one child at `prio:0` naming the files; that open child is the
// memory against a second one, and the last look (its time and the base's commit) is a file, so a restart keeps both.
// An epic whose final pull request is at the pass or waits for the chef is not changed, unless it conflicts.
// A `parked` epic is not looked at, and its look is not written, so it is brought up to date once unparked (#5075).
// A ticket's branch is never touched: it takes the epic's branch in at its own next step (`prepare`), no try counted.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hasRun, repairTitle, resultOf } from "./epic-ci.ts";
import { epicBranch, openEpicChild } from "./epics.ts";
import type { Issue } from "./kitchen/decide.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { unlessTimedOut } from "./worktree-git.ts";

export const SYNC_EVERY_MS = 60 * 60_000;
export const syncTitle = (epic: number, base: string) => `Epic #${epic}: merge ${base} into ${epicBranch(epic)}`;
type Look = { at: number; base: string };
type Deps = { act: Pick<Gestures, "open" | "comment">; git: Git; gh: Gh; repo: string; clone: string; worktrees: string; base: string; state: string; now: () => number; log: (line: string) => void };

export const STALE_AFTER_MS = 15 * 60_000;
type Stale = { sha: string; since: number; tried: boolean; logged: boolean };

export async function syncEpicBranches(state: { issues: Issue[]; prs: Array<{ issue: number }>; epicBranches: number[] }, deps: Deps): Promise<void> {
  const { act, git, gh, repo, clone, base, log } = deps;
  const read = <T>(name: string) => (existsSync(join(deps.state, name)) ? JSON.parse(readFileSync(join(deps.state, name), "utf8")) : {}) as Record<number, T>;
  const looks = read<Look>("epic-sync.json");
  const stale = read<Stale>("epic-stale.json");
  const epics = state.issues.filter((one) => one.trusted && one.labels.includes("epic") && state.epicBranches.includes(one.number));
  const childOpen = (epic: number, ...titles: string[]) => state.issues.some((child) => child.epic === epic && titles.includes(child.title));
  const quietOf = (epic: Issue) => state.prs.some((pr) => pr.issue === epic.number) || epic.labels.some((label) => label === "in-pass" || label === "human" || label.startsWith("parked"));
  if (epics.length === 0) return;
  // Brings the base into the epic's branch in a worktree: pushed when clean (unless `quiet`), else one child names the files. Returns the pushed commit, or "".
  const bringIn = async (epic: Issue, quiet: boolean): Promise<string> => {
    const branch = epicBranch(epic.number);
    const wt = join(deps.worktrees, `epic-${epic.number}`);
    try {
      if (await git(clone, ["merge-base", "--is-ancestor", `origin/${base}`, `origin/${branch}`]).then(() => true, unlessTimedOut(() => false))) return "";
      await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
      await git(clone, ["worktree", "add", "--force", "--detach", wt, `origin/${branch}`]);
      if (await git(wt, ["merge", "--no-ff", "--no-edit", `origin/${base}`]).then(() => true, unlessTimedOut(() => false))) {
        if (quiet) return "";
        await git(wt, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
        log(`#${epic.number} epic: ${base} merged into ${branch}`);
        return (await git(wt, ["rev-parse", "HEAD"])).trim();
      }
      const files = (await git(wt, ["diff", "--name-only", "--diff-filter=U"])).split("\n").filter(Boolean);
      await git(wt, ["merge", "--abort"]).catch(() => "");
      if (state.issues.some((child) => child.epic === epic.number && (quiet || child.title === syncTitle(epic.number, base)))) return "";
      const title = syncTitle(epic.number, base);
      const child = await openEpicChild(act, epic, title.replace(/^Epic #\d+: /, ""), `The branch ${branch} conflicts with ${base}. Merge \`origin/${base}\` into it and resolve the conflicts in:\n\n${files.map((name) => `- \`${name}\``).join("\n")}`, `its branch conflicts with ${base}`, ["prio:0"]);
      state.issues.push({ number: child, title, labels: ["fire", "prio:0"], trusted: true, dependsOn: [], epic: epic.number });
      log(`#${epic.number} epic: ${base} conflicts with ${branch} (${files.join(", ")}), child #${child} opened`);
    } catch (error) {
      log(`#${epic.number} epic branch not brought up to date — ${(error as Error).message}`);
    } finally {
      await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
    }
    return "";
  };
  try {
    await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
    const tip = (await git(clone, ["rev-parse", `origin/${base}`])).trim();
    let baseGreen: Promise<boolean> | undefined;
    const green = () => (baseGreen ??= resultOf(gh, repo, base, tip).then((result) => result.state === "green"));
    const due = epics.filter((one) => !one.labels.includes("parked") && deps.now() - (looks[one.number]?.at ?? Number.NEGATIVE_INFINITY) >= SYNC_EVERY_MS
      && !childOpen(one.number, syncTitle(one.number, base), repairTitle(one.number)) && looks[one.number]?.base !== tip);
    if (due.length > 0 && (await green())) for (const epic of due) {
      await bringIn(epic, quietOf(epic)); // at the pass or waiting for the chef: the branch changes only to say it conflicts
      looks[epic.number] = { at: deps.now(), base: tip };
    }
    // A branch whose workflows start no run on a push (made before #4919) is never judged: after 15 minutes with none, the base comes in, whatever the hour says (#4954).
    for (const epic of epics.filter((one) => !quietOf(one) && !childOpen(one.number, repairTitle(one.number)))) {
      try {
        const branch = epicBranch(epic.number);
        const sha = (await git(clone, ["rev-parse", `origin/${branch}`])).trim();
        const files = (await git(clone, ["ls-tree", "--name-only", `origin/${branch}`, ".github/workflows/"])).split("\n").filter((name) => /\.ya?ml$/.test(name));
        const starts = (await Promise.all(files.map((name) => git(clone, ["show", `origin/${branch}:${name}`])))).some((text) => /epic\/\*\*/.test(text));
        if (files.length === 0 || starts || (await hasRun(gh, repo, branch, sha))) { delete stale[epic.number]; continue; }
        const rec = stale[epic.number]?.sha === sha ? stale[epic.number] as Stale : (stale[epic.number] = { sha, since: deps.now(), tried: false, logged: false });
        if (deps.now() - rec.since < STALE_AFTER_MS || rec.logged) continue;
        if (rec.tried) {
          rec.logged = true;
          log(`#${epic.number} epic: still no run for ${sha.slice(0, 7)} of ${branch} after ${base} was merged in or conflicted: its workflows have no \`push\` on \`epic/**\``);
        } else if (await green()) {
          const pushed = await bringIn(epic, false);
          looks[epic.number] = { at: deps.now(), base: tip };
          stale[epic.number] = { sha: pushed || sha, since: deps.now(), tried: true, logged: false };
        }
      } catch (error) {
        log(`#${epic.number} epic branch with no run not checked — ${(error as Error).message}`);
      }
    }
  } catch (error) {
    log(`epic branches not brought up to date — ${(error as Error).message}`);
  } finally {
    writeFileSync(join(deps.state, "epic-sync.json"), JSON.stringify(looks));
    writeFileSync(join(deps.state, "epic-stale.json"), JSON.stringify(stale));
  }
}
