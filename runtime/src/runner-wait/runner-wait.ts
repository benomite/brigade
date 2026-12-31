import { readState, writeState } from "../shared/index.ts";
import type { Issue, PullRequest, Gestures } from "../kitchen/index.ts";

export const RERUN_BACKOFF_MS = 5 * 60_000;
export const RERUN_BACKOFF_MAX_MS = 60 * 60_000;
type Wait = { head: string; at: number; reruns: number };
type Deps = { file: string; act: Pick<Gestures, "failedLogs" | "failedJobs" | "rerunFailed" | "comment">; now: () => number; log: (line: string) => void };

export function runnerWait({ file, act, now, log }: Deps) {
  return async function waitedFor(issue: Issue, pr: PullRequest): Promise<boolean> {
    const logs = await act.failedLogs(pr.number).catch(() => []), head = pr.head;
    if (head === undefined || logs.length === 0 || !logs.every((one) => one.unstarted)) return false;
    const waits = readState<Record<number, Wait | undefined>>(file, {}, log), waited = waits[issue.number];
    const keep = (wait: Wait) => writeState(file, { ...waits, [issue.number]: wait });
    if (waited?.head !== head) {
      keep({ head, at: now(), reruns: 0 });
      await act.comment(issue.number, `Infrastructure wait, not a refusal: no runner started ${logs.map((one) => one.name).join(", ")} on commit ${head.slice(0, 7)}, so nothing of the delivery was tested. No try is counted and no cook is sent; the jobs run again later, with a growing delay.`);
    } else if (now() - waited.at >= Math.min(RERUN_BACKOFF_MS * 2 ** waited.reruns, RERUN_BACKOFF_MAX_MS)) {
      for (const run of new Set((await act.failedJobs(head)).map((one) => one.run))) await act.rerunFailed(run).catch((error: Error) => log(`#${issue.number} CI run ${run} could not run again — ${error.message}`));
      keep({ head, at: now(), reruns: waited.reruns + 1 });
    }
    return true;
  };
}
