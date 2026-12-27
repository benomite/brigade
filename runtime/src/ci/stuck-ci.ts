import { readState, writeState, LABELS } from "../shared/index.ts";
import { type Issue, type PullRequest, type Gestures, parkForSupervisor } from "../kitchen/index.ts";

export const STUCK_MS = 30 * 60_000, NO_RUN_MS = 10 * 60_000;

type Memory = Record<string, { head: string; since: number; retriggered?: number; updated?: boolean; runs?: string }>;
const OK = new Set(["success", "skipped", "neutral"]);
type Deps = { file: string; act: Pick<Gestures, "labels" | "comment" | "runs" | "cancelRun" | "restartPr" | "updatePr">; now: () => number; log: (line: string) => void };

export function stuckCiWatch({ file, act, now, log }: Deps) {
  return async function unstick({ issues, prs }: { issues: Issue[]; prs: PullRequest[] }) {
    const before: Memory = readState(file, {}, log), memory: Memory = {}, at = now();
    for (const pr of prs.filter((one) => (one.checks === "pending" || (one.checks === "none" && (prs.some((other) => other.checks !== "none") || issues.some((it) => it.number === one.issue && it.labels.includes(LABELS.inPass))))) && !one.conflicting)) {
      const head = pr.head ?? "", last = before[pr.number];
      const seen = last?.head === head ? last : last?.updated ? { head, since: at, retriggered: last.retriggered, updated: true } : undefined;
      const entry = memory[pr.number] = seen ?? { head, since: at };
      if (at - entry.since < (pr.checks === "none" ? NO_RUN_MS : STUCK_MS)) continue;
      const minutes = Math.round((at - entry.since) / 60_000), issue = issues.find((one) => one.number === pr.issue);
      const all = await act.runs(head);
      const runs = all.filter((run) => run.status !== "completed"), latest = [...new Map(all.sort((a, b) => a.id - b.id).map((run) => [run.name, run])).values()];
      entry.runs = all.length === 0 ? "the code host created no run for this commit" : all.map((run) => `run ${run.id} (${run.name}, ${run.event}): ${run.status}${run.conclusion ? `/${run.conclusion}` : ""}`).join("; ");
      if (all.length > 0 && runs.length === 0 && !latest.some((run) => run.conclusion === "cancelled")) {
        pr.failing = latest.filter((run) => !OK.has(run.conclusion ?? "")).map((run) => run.name), pr.checks = pr.failing.length > 0 ? "failure" : "success";
        log(`PR #${pr.number}: every run of ${head.slice(0, 7)} is over but the PR still reads ${pr.checks} — verdict from the runs: ${pr.checks} (${entry.runs})`);
        continue;
      }
      if (entry.retriggered === undefined) {
        entry.retriggered = at;
        writeState(file, { ...before, ...memory });
        for (const run of runs) await act.cancelRun(run.id);
        await act.restartPr(pr.number).catch((error: Error) => log(`PR #${pr.number} could not be closed to start its CI again — ${error.message}`));
        log(`PR #${pr.number} has had ${pr.checks === "none" ? "no CI run" : "its CI pending"} for ${minutes} minutes (${runs.length} unfinished run${runs.length === 1 ? "" : "s"}): cancelled, the pull request closed and reopened to start it again`);
      } else if (pr.checks === "none" && !entry.updated && at - entry.retriggered >= NO_RUN_MS && at - entry.retriggered < STUCK_MS) {
        entry.updated = true;
        await act.updatePr(pr.number).catch((error: Error) => log(`PR #${pr.number} could not be brought up to date with its base — ${error.message}`));
        log(`PR #${pr.number} still has no CI run ${Math.round((at - entry.retriggered) / 60_000)} minutes after its restart: its branch brought up to date with its base to start one`);
      } else if (at - entry.retriggered >= STUCK_MS && issue !== undefined && issue.labels.includes(LABELS.inPass)) {
        await parkForSupervisor(act, issue.number, `the CI of PR #${pr.number} (commit ${head.slice(0, 7)}) has been pending for ${minutes} minutes, and starting it again (its unfinished runs cancelled, the pull request closed and reopened) did not give it a result. On GitHub: ${entry.runs}. No pass can judge it without one.`);
        log(`#${issue.number} parked for the supervisor — the CI of PR #${pr.number} is stuck pending after ${minutes} minutes`);
        delete memory[pr.number];
      }
    }
    writeState(file, memory);
  };
}
