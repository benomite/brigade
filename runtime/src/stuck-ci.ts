// A pull request whose CI stays 'pending' is told apart from one whose checks are merely running. The time a head has
// been pending runs from when the kitchen first saw it so, kept on disk across restarts. Past `STUCK_MS` the head's
// unfinished Actions runs are cancelled and the PR is closed and reopened, which starts its `pull_request` workflows
// again; a head with no check at all (a push made with GITHUB_TOKEN starts no `pull_request` run) counts the same while
// another pull request has a check, or its ticket is in pass (a PR last updated before the workflow reached main gets
// no run by itself, #5824); if it is still pending `STUCK_MS` later, its ticket is parked for the supervisor
// with the cause, never left in pass. When every run of the head is over yet the PR still reads pending or has no check
// (a stale suite no restart can end), the verdict is the runs'. The parking comment names the runs and their states.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export const STUCK_MS = 30 * 60_000, NO_RUN_MS = 10 * 60_000; // a head GitHub gave no run at all is restarted sooner (#5826)

type Memory = Record<string, { head: string; since: number; retriggered?: number; updated?: boolean; runs?: string }>;
const OK = new Set(["success", "skipped", "neutral"]);
type Deps = { file: string; act: Pick<Gestures, "labels" | "comment" | "runs" | "cancelRun" | "restartPr" | "updatePr">; now: () => number; log: (line: string) => void };

export function stuckCiWatch({ file, act, now, log }: Deps) {
  return async function unstick({ issues, prs }: { issues: Issue[]; prs: PullRequest[] }) {
    const before: Memory = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}, memory: Memory = {}, at = now();
    for (const pr of prs.filter((one) => (one.checks === "pending" || (one.checks === "none" && (prs.some((other) => other.checks !== "none") || issues.some((it) => it.number === one.issue && it.labels.includes(LABELS.inPass))))) && !one.conflicting)) {
      const head = pr.head ?? "", last = before[pr.number];
      // The head our own update made is new: the restart and update stay remembered, or the cycle would never end (#5837).
      const seen = last?.head === head ? last : last?.updated ? { head, since: at, retriggered: last.retriggered, updated: true } : undefined;
      const entry = memory[pr.number] = seen ?? { head, since: at };
      if (at - entry.since < (pr.checks === "none" ? NO_RUN_MS : STUCK_MS)) continue;
      const minutes = Math.round((at - entry.since) / 60_000), issue = issues.find((one) => one.number === pr.issue);
      const all = await act.runs(head);
      const runs = all.filter((run) => run.status !== "completed"), latest = [...new Map(all.sort((a, b) => a.id - b.id).map((run) => [run.name, run])).values()];
      entry.runs = all.length === 0 ? "GitHub created no workflow run for this commit" : all.map((run) => `run ${run.id} (${run.name}, ${run.event}): ${run.status}${run.conclusion ? `/${run.conclusion}` : ""}`).join("; ");
      if (all.length > 0 && runs.length === 0 && !latest.some((run) => run.conclusion === "cancelled")) {
        pr.failing = latest.filter((run) => !OK.has(run.conclusion ?? "")).map((run) => run.name), pr.checks = pr.failing.length > 0 ? "failure" : "success";
        log(`PR #${pr.number}: every run of ${head.slice(0, 7)} is over but the PR still reads ${pr.checks} — verdict from the runs: ${pr.checks} (${entry.runs})`);
        continue;
      }
      if (entry.retriggered === undefined) {
        entry.retriggered = at;
        writeFileSync(file, JSON.stringify({ ...before, ...memory }));
        for (const run of runs) await act.cancelRun(run.id);
        await act.restartPr(pr.number).catch((error: Error) => log(`PR #${pr.number} could not be closed to start its CI again — ${error.message}`));
        log(`PR #${pr.number} has had ${pr.checks === "none" ? "no CI run" : "its CI pending"} for ${minutes} minutes (${runs.length} unfinished run${runs.length === 1 ? "" : "s"}): cancelled, the pull request closed and reopened to start it again`);
      } else if (pr.checks === "none" && !entry.updated && at - entry.retriggered >= NO_RUN_MS && at - entry.retriggered < STUCK_MS) {
        // Closing and reopening gave no run: a new head (the branch brought up to date with the base) starts the workflows the PR predates (#5837).
        entry.updated = true;
        await act.updatePr(pr.number).catch((error: Error) => log(`PR #${pr.number} could not be brought up to date with its base — ${error.message}`));
        log(`PR #${pr.number} still has no CI run ${Math.round((at - entry.retriggered) / 60_000)} minutes after its restart: its branch brought up to date with its base to start one`);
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
