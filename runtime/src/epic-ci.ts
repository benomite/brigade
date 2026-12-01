// The CI result of an epic's branch (#4923). A red `epic/<n>` opens one repair ticket, a child of the epic at `prio:0`,
// so a cook repairs it on that branch; a fix merged on the base reaches the branch by merging the base into it once the
// base is green: the branch is brought up to date, never repaired twice. Both are plain git and GitHub reads, no agent.
import { join } from "node:path";
import { epicBranch, openEpicChild } from "./epics.ts";
import { failureBlocks, failureLines } from "./failure-lines.ts";
import type { Issue } from "./kitchen/decide.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { unlessTimedOut } from "./worktree-git.ts";

export const repairTitle = (epic: number) => `Epic #${epic}: repair the red branch ${epicBranch(epic)}`;
type Failure = { run: string; job: number; name: string };
export type Result = { state: "green" | "red" | "waiting"; failures: Failure[] };
type Run = { id: number; workflow_id: number; name: string; status: string; conclusion: string | null };

// The result of the commit `sha` of a branch: its latest run of each workflow, all over; none yet, or one still running, is `waiting`.
export async function resultOf(gh: Gh, repo: string, branch: string, sha: string): Promise<Result> {
  const { workflow_runs } = JSON.parse(await gh(["api", `repos/${repo}/actions/runs?branch=${branch}&head_sha=${sha}&per_page=50`])) as { workflow_runs: Run[] };
  const latest = [...new Map([...workflow_runs].reverse().map((run) => [run.workflow_id, run])).values()];
  if (latest.length === 0 || latest.some((run) => run.status !== "completed")) return { state: "waiting", failures: [] };
  const red = latest.filter((run) => ["failure", "timed_out", "startup_failure"].includes(run.conclusion ?? ""));
  const jobs = await Promise.all(red.map(async (run) => (JSON.parse(await gh(["api", `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`])) as { jobs: Array<{ id: number; name: string; conclusion: string | null }> }).jobs.filter((job) => job.conclusion === "failure").map((job) => ({ run: run.name, job: job.id, name: job.name }))));
  return { state: red.length > 0 ? "red" : "green", failures: jobs.flat() };
}

// Whether any workflow has a run for the commit `sha` of a branch (#4954): none means nothing ever started one.
export async function hasRun(gh: Gh, repo: string, branch: string, sha: string): Promise<boolean> {
  return (JSON.parse(await gh(["api", `repos/${repo}/actions/runs?branch=${branch}&head_sha=${sha}&per_page=1`])) as { workflow_runs: Run[] }).workflow_runs.length > 0;
}

// What a failing job says: its failures, each with its lines (the duration guard's slow test and limit, #5088), else the last lines of its log.
async function whatFailed(gh: Gh, repo: string, failures: Failure[], mask: (raw: string) => string): Promise<string> {
  const lines = await Promise.all(failures.slice(0, 5).map(async (one) => {
    const log = await gh(["run", "view", "--job", String(one.job), "-R", repo, "--log-failed"]).then((raw) => raw.split("\n").map((line) => line.replace(/^[^\t]*\t[^\t]*\t/, "")), () => ["(log unreadable)"]);
    const tests = failureBlocks(log, 3).slice(0, 20);
    return `- ${one.run} / ${one.name}:\n${(tests.length > 0 ? tests : failureLines(log.filter(Boolean), 15).split("\n")).map((line) => `  ${line.trim()}`).join("\n")}`;
  }));
  return mask(lines.join("\n"));
}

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
        const wt = join(deps.worktrees, `epic-${epic.number}`);
        try {
          await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
          await git(clone, ["worktree", "add", "--force", "--detach", wt, `origin/${branch}`]);
          if (await git(wt, ["merge", "--no-edit", `origin/${base}`]).then(() => true, unlessTimedOut(() => false))) {
            await git(wt, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
            log(`#${epic.number} epic: ${base} is green and was merged into ${branch}, which is red`);
            continue;
          }
          await git(wt, ["merge", "--abort"]).catch(() => "");
          conflict = ` ${base} is green but conflicts with the branch: merge \`origin/${base}\` into it too.`;
        } finally {
          await git(clone, ["worktree", "remove", "--force", wt]).catch(() => "");
        }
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
