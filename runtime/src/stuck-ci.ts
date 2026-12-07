// A pull request whose CI stays 'pending' is told apart from one whose checks are merely running (#5430). The time a
// head has been pending runs from when the kitchen first saw it so, kept on disk across restarts. Past `STUCK_MS` the
// head's unfinished Actions runs are cancelled and the PR is closed and reopened, which starts its `pull_request` workflows
// again; a head with no check at all (a push made with GITHUB_TOKEN starts no `pull_request` run, #5438) counts the same
// while another pull request has a check, i.e. while the project has a CI; if it is still pending `STUCK_MS` later, its ticket is parked for the supervisor with the cause, never left in pass.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";

export const STUCK_MS = 30 * 60_000;

type Memory = Record<string, { head: string; since: number; retriggered?: number }>;
type Deps = { file: string; gh: Gh; repo: string; act: Pick<Gestures, "labels" | "comment">; now: () => number; log: (line: string) => void };

export function stuckCiWatch({ file, gh, repo, act, now, log }: Deps) {
  return async function unstick({ issues, prs }: { issues: Issue[]; prs: PullRequest[] }) {
    const before: Memory = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, memory: Memory = {}, at = now();
    for (const pr of prs.filter((one) => (one.checks === "pending" || (one.checks === "none" && prs.some((other) => other.checks !== "none"))) && !one.conflicting)) {
      const head = pr.head ?? "", seen = before[pr.number]?.head === head ? before[pr.number] : undefined;
      const entry = memory[pr.number] = seen ?? { head, since: at };
      if (at - entry.since < STUCK_MS) continue;
      const minutes = Math.round((at - entry.since) / 60_000), issue = issues.find((one) => one.number === pr.issue);
      if (entry.retriggered === undefined) {
        entry.retriggered = at;
        writeFileSync(file, JSON.stringify({ ...before, ...memory }));
        const runs = await gh(["api", `repos/${repo}/actions/runs?head_sha=${head}&per_page=50`]).then((out) => (JSON.parse(out) as { workflow_runs: Array<{ id: number; status: string }> }).workflow_runs.filter((run) => run.status !== "completed"), () => []);
        for (const run of runs) await gh(["run", "cancel", String(run.id), "-R", repo]).catch(() => "");
        await gh(["pr", "close", String(pr.number), "-R", repo]).then(() => gh(["pr", "reopen", String(pr.number), "-R", repo]), (error: Error) => log(`PR #${pr.number} could not be closed to start its CI again — ${error.message}`));
        log(`PR #${pr.number} has had ${pr.checks === "none" ? "no CI run" : "its CI pending"} for ${minutes} minutes (${runs.length} unfinished run${runs.length === 1 ? "" : "s"}): cancelled, the pull request closed and reopened to start it again`);
      } else if (at - entry.retriggered >= STUCK_MS && issue !== undefined && issue.labels.includes(LABELS.inPass)) {
        await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
        await act.comment(issue.number, `Parked for the supervisor: the CI of PR #${pr.number} (commit ${head.slice(0, 7)}) has been pending for ${minutes} minutes, and starting it again (its unfinished runs cancelled, the pull request closed and reopened) did not give it a result. No pass can judge it without one.`);
        log(`#${issue.number} parked for the supervisor — the CI of PR #${pr.number} is stuck pending after ${minutes} minutes`);
        delete memory[pr.number];
      }
    }
    writeFileSync(file, JSON.stringify(memory));
  };
}
