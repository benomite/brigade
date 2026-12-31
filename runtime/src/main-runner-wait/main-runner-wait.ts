import { join } from "node:path";
import { readState, writeState } from "../shared/index.ts";
import type { Run } from "../code-host/index.ts";
import type { Gestures } from "../kitchen/index.ts";
import { RERUN_BACKOFF_MS, RERUN_BACKOFF_MAX_MS } from "../runner-wait/index.ts";

type Wait = { sha: string; rerunAt: number; reruns: number };
type Deps = { state: string; act: Pick<Gestures, "rerunFailed" | "failedJobs" | "failedLogs">; now: () => number; log: (line: string) => void };

export function mainRunnerWait({ state, act, now, log }: Deps) {
  const file = join(state, "main-runner-wait.json");
  async function noJobStarted(sha: string): Promise<boolean> {
    if ((await act.failedJobs(sha)).length === 0) return true;
    const logs = await act.failedLogs(sha).catch(() => []);
    return logs.length > 0 && logs.every((one) => one.unstarted);
  }
  return async function waitedFor(sha: string, red: Run[]): Promise<boolean> {
    if (!(await noJobStarted(sha))) return false;
    const waited = readState<Wait | null>(file, null, log), names = red.map((run) => run.name).join(", ");
    if (waited?.sha !== sha) {
      writeState(file, { sha, rerunAt: now(), reruns: 0 });
      log(`main: ${names} ended on ${sha.slice(0, 7)} without any job starting — an infrastructure wait, not a red main and not a fault of the code: no repair ticket, the run goes again later with a growing delay`);
    } else if (now() - waited.rerunAt >= Math.min(RERUN_BACKOFF_MS * 2 ** waited.reruns, RERUN_BACKOFF_MAX_MS)) {
      for (const run of red) await act.rerunFailed(run.id).catch((error: Error) => log(`main: run ${run.id} could not run again — ${error.message}`));
      writeState(file, { sha, rerunAt: now(), reruns: waited.reruns + 1 });
    }
    return true;
  };
}
