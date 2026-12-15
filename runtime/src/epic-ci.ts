// The CI result of an epic's branch. A red `epic/<n>` opens one repair ticket, a child of the epic at `prio:0`,
// so a cook repairs it on that branch; a fix merged on the base reaches the branch by merging the base into it once the
// base is green: the branch is brought up to date, never repaired twice. No agent.
import { join } from "node:path";
import { bringBaseIn } from "./code-host/github/branch.ts";
import { resultOf, whatFailed, type Result } from "./code-host/github/ci.ts";
import { epicBranch, openEpicChild } from "./epics.ts";
import type { Issue } from "./kitchen/decide.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { unlessTimedOut } from "./worktree-git.ts";

export const repairTitle = (epic: number) => `Epic #${epic}: repair the red branch ${epicBranch(epic)}`;
type Deps = { act: Pick<Gestures, "open" | "comment">; git: Git; gh: Gh; repo: string; clone: string; worktrees: string; base: string; mask: (raw: string) => string; log: (line: string) => void };

export async function keepEpicBranchesGreen(state: { issues: Issue[]; prs: Array<{ issue: number }>; epicBranches: number[] }, deps: Deps): Promise<void> {
  const { act, git, gh, repo, clone, base, log } = deps;
  const waiting = (one: Issue) => one.labels.some((label) => label.startsWith("parked") || label === "human");
  // An open repair ticket is the only memory: it survives a restart, and a second one waits for it to close.
  const epics = state.issues.filter((one) => one.trusted && one.labels.includes("epic") && state.epicBranches.includes(one.number) && !waiting(one)
    && !state.prs.some((pr) => pr.issue === one.number) && !state.issues.some((child) => child.epic === one.number && child.title === repairTitle(one.number)));
  if (epics.length === 0) return;
  await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
  const shaOf = async (branch: string) => (await git(clone, ["rev-parse", `origin/${branch}`])).trim();
  let baseResult: Promise<Result> | undefined;
  for (const epic of epics) {
    const branch = epicBranch(epic.number);
    try {
      const mine = await resultOf(gh, repo, branch, await shaOf(branch));
      if (mine.state !== "red") continue;
      // A red branch is blamed on the base until the base is green; then it takes the base in, or is repaired.
      baseResult ??= shaOf(base).then((sha) => resultOf(gh, repo, base, sha));
      if ((await baseResult).state !== "green") continue;
      let conflict = "";
      if (await git(clone, ["merge-base", "--is-ancestor", `origin/${base}`, `origin/${branch}`]).then(() => false, unlessTimedOut(() => true))) {
        if ("sha" in await bringBaseIn(git, clone, join(deps.worktrees, `epic-${epic.number}`), branch, base)) {
          log(`#${epic.number} epic: ${base} is green and was merged into ${branch}, which is red`);
          continue;
        }
        conflict = ` ${base} is green but conflicts with the branch: merge \`origin/${base}\` into it too.`;
      }
      const title = repairTitle(epic.number);
      const why = `its branch is red, ${base} is green`;
      const child = await openEpicChild(act, epic, title.replace(/^Epic #\d+: /, ""), `The branch ${branch} is red. Failing:\n\n${await whatFailed(gh, repo, mine.failures, deps.mask)}\n\nFix it on the branch ${branch}.${conflict}`, why, ["prio:0"]);
      state.issues.push({ number: child, title, labels: ["fire", "prio:0"], trusted: true, dependsOn: [], epic: epic.number });
      log(`#${epic.number} epic: ${branch} is red, repair ticket #${child} opened`);
    } catch (error) {
      log(`#${epic.number} epic branch not checked — ${(error as Error).message}`);
    }
  }
}
