import { readState, writeState } from "../shared/index.ts";
import { type Issue, type PullRequest, type Gestures } from "../kitchen/index.ts";

export const RERUN_BACKOFF_MS = 5 * 60_000, RERUN_BACKOFF_MAX_MS = 60 * 60_000, RUNNER_WAIT_SAID_MS = 2 * 60 * 60_000;

type Wait = { head: string; rerunAt: number; reruns: number; since: number; said?: true };
type Deps = { file: string; act: Pick<Gestures, "failedLogs" | "failedJobs" | "rerunFailed" | "comment">; now: () => number; log: (line: string) => void };

export function runnerWait({ file, act, now, log }: Deps) {
  return async function waitedFor(issue: Issue, pr: PullRequest): Promise<boolean> {
    const logs = await act.failedLogs(pr.number).catch(() => []);
    if (logs.length === 0 || !logs.every((one) => one.unstarted) || pr.head === undefined) return false;
    const waits = readState<Record<number, Wait | undefined>>(file, {}, log), at = now();
    const before = waits[issue.number]?.head === pr.head ? waits[issue.number] as Wait : undefined;
    const wait: Wait = before ?? { head: pr.head, rerunAt: at, reruns: 0, since: at };
    const keep = () => writeState(file, { ...waits, [issue.number]: wait });
    if (before === undefined) log(`#${issue.number} CI never started on ${pr.head.slice(0, 7)} (${logs.map((one) => one.name).join(", ")}): no try counted, no cook sent, its jobs run again later`);
    if (at - wait.rerunAt >= Math.min(RERUN_BACKOFF_MS * 2 ** wait.reruns, RERUN_BACKOFF_MAX_MS) && before !== undefined) {
      for (const run of new Set((await act.failedJobs(pr.head)).map((one) => one.run))) await act.rerunFailed(run).catch((error: Error) => log(`#${issue.number} CI run ${run} could not run again — ${error.message}`));
      wait.rerunAt = at, wait.reruns += 1;
    }
    if (at - wait.since >= RUNNER_WAIT_SAID_MS && !wait.said) {
      wait.said = true;
      await act.comment(issue.number, `Infrastructure wait, not a refusal: the CI jobs of commit ${pr.head.slice(0, 7)} have not started for ${Math.round((at - wait.since) / 60_000)} minutes (${logs.map((one) => one.name).join(", ")}: no runner was acquired). No try is counted and no cook is sent; the jobs keep running again with a growing delay.`);
    }
    keep();
    return true;
  };
}
