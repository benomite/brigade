// A pull request whose CI stays 'pending' is told apart from one whose checks are merely running (#5430). The time a
// head has been pending runs from when the kitchen first saw it so, kept on disk across restarts. Past `STUCK_MS` the
// head's unfinished Actions runs are cancelled and the PR is closed and reopened, which starts its `pull_request` workflows
// again; a head with no check at all (a push made with GITHUB_TOKEN starts no `pull_request` run, #5438) counts the same
// while another pull request has a check, i.e. while the project has a CI; if it is still pending `STUCK_MS` later, its ticket is parked for the supervisor with the cause, never left in pass.
// When every run of the head is over yet a check suite still reads unfinished (a stale suite no restart can end, #5484), the verdict is the runs': the PR is
// handed on with it. The parking comment names the runs of the head and their states.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";

export const STUCK_MS = 30 * 60_000;

type Memory = Record<string, { head: string; since: number; retriggered?: number; runs?: string }>;
type Run = { id: number; name: string; event: string; status: string; conclusion: string | null };
const OK = new Set(["success", "skipped", "neutral"]);
type Deps = { file: string; gh: Gh; repo: string; act: Pick<Gestures, "labels" | "comment">; now: () => number; log: (line: string) => void };

export function stuckCiWatch({ file, gh, repo, act, now, log }: Deps) {
  return async function unstick({ issues, prs }: { issues: Issue[]; prs: PullRequest[] }) {
    const before: Memory = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, memory: Memory = {}, at = now();
    for (const pr of prs.filter((one) => (one.checks === "pending" || (one.checks === "none" && prs.some((other) => other.checks !== "none"))) && !one.conflicting)) {
      const head = pr.head ?? "", seen = before[pr.number]?.head === head ? before[pr.number] : undefined;
      const entry = memory[pr.number] = seen ?? { head, since: at };
      if (at - entry.since < STUCK_MS) continue;
      const minutes = Math.round((at - entry.since) / 60_000), issue = issues.find((one) => one.number === pr.issue);
      const all = await gh(["api", `repos/${repo}/actions/runs?head_sha=${head}&per_page=50`]).then((out) => (JSON.parse(out) as { workflow_runs: Run[] }).workflow_runs, () => [] as Run[]);
      const runs = all.filter((run) => run.status !== "completed"), latest = [...new Map(all.sort((a, b) => a.id - b.id).map((run) => [run.name, run])).values()];
      entry.runs = all.length === 0 ? "GitHub created no workflow run for this commit" : all.map((run) => `run ${run.id} (${run.name}, ${run.event}): ${run.status}${run.conclusion ? `/${run.conclusion}` : ""}`).join("; ");
      if (pr.checks === "pending" && pr.suite === true && all.length > 0 && runs.length === 0 && !latest.some((run) => run.conclusion === "cancelled")) {
        pr.failing = latest.filter((run) => !OK.has(run.conclusion ?? "")).map((run) => run.name), pr.checks = pr.failing.length > 0 ? "failure" : "success";
        log(`PR #${pr.number}: every run of ${head.slice(0, 7)} is over but a check suite stays unfinished — verdict from the runs: ${pr.checks} (${entry.runs})`);
        continue;
      }
      if (entry.retriggered === undefined) {
        entry.retriggered = at;
        writeFileSync(file, JSON.stringify({ ...before, ...memory }));
        for (const run of runs) await gh(["run", "cancel", String(run.id), "-R", repo]).catch(() => "");
        await gh(["pr", "close", String(pr.number), "-R", repo]).then(() => gh(["pr", "reopen", String(pr.number), "-R", repo]), (error: Error) => log(`PR #${pr.number} could not be closed to start its CI again — ${error.message}`));
        log(`PR #${pr.number} has had ${pr.checks === "none" ? "no CI run" : "its CI pending"} for ${minutes} minutes (${runs.length} unfinished run${runs.length === 1 ? "" : "s"}): cancelled, the pull request closed and reopened to start it again`);
      } else if (at - entry.retriggered >= STUCK_MS && issue !== undefined && issue.labels.includes(LABELS.inPass)) {
        await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
        await act.comment(issue.number, `Parked for the supervisor: the CI of PR #${pr.number} (commit ${head.slice(0, 7)}) has been pending for ${minutes} minutes, and starting it again (its unfinished runs cancelled, the pull request closed and reopened) did not give it a result. On GitHub: ${entry.runs}. No pass can judge it without one.`);
        log(`#${issue.number} parked for the supervisor — the CI of PR #${pr.number} is stuck pending after ${minutes} minutes`);
        delete memory[pr.number];
      }
    }
    writeFileSync(file, JSON.stringify(memory));
  };
}
