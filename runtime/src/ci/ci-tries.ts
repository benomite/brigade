import { readState, writeState } from "../shared/index.ts";
import { runnerWait } from "../runner-wait/index.ts";
import { type Issue, type PullRequest, type Gestures, parkForSupervisor } from "../kitchen/index.ts";

type Counted = { head: string; jobs?: number[] };
type Deps = { file: string; waitFile: string; act: Gestures; now: () => number; log: (line: string) => void };

export function ciTries({ file, waitFile, act, now, log }: Deps) {
  const waitedFor = runnerWait({ file: waitFile, act, now, log });
  const read = (): Record<string, Counted | undefined> => readState(file, {}, log);
  const keep = (issue: number, counted: Counted) => writeState(file, { ...read(), [issue]: counted });
  async function park(issue: Issue, head: string, why: string, cause: string) {
    keep(issue.number, { head });
    await parkForSupervisor(act, issue.number, `commit ${head.slice(0, 7)} was delivered again unchanged after its CI failed, and ${why}. Its failure already counted one try; delivering it again cannot fix it. Last reason: ${cause}`);
    log(`#${issue.number} parked for the supervisor — commit ${head.slice(0, 7)} delivered again, ${why}`);
  }
  return async function redTry(issue: Issue, pr: PullRequest, reason: string, details: () => Promise<string>, toCook: (details: string, counts: boolean) => Promise<void>): Promise<void> {
    if (await waitedFor(issue, pr)) return;
    const head = pr.head, counted = read()[issue.number], logs = await act.failedLogs(pr.number).catch(() => []);
    if (logs.length > 0 && logs.every((one) => one.unlogged)) return toCook(await details(), false);
    if (head === undefined) return toCook(await details(), true);
    if (counted?.head !== head) return toCook(await details(), true).then(() => keep(issue.number, { head }));
    const failed = await act.failedJobs(head);
    if (counted.jobs === undefined) {
      const runs = [...new Set(failed.map((one) => one.run))];
      if (runs.length === 0) return park(issue, head, "it has no failed job to run again", `${reason}${await details()}`);
      try {
        for (const run of runs) await act.rerunFailed(run);
      } catch (error) {
        return park(issue, head, `its failed jobs could not run again (${(error as Error).message})`, `${reason}${await details()}`);
      }
      keep(issue.number, { head, jobs: failed.map((one) => one.job) });
      await act.comment(issue.number, `Delivered again with the same commit ${head.slice(0, 7)}, whose CI already failed and counted one try: no try is counted, and its failed jobs run again once.`);
      return log(`#${issue.number} delivered again unchanged — its failed jobs run again`);
    }
    if (failed.some((one) => counted.jobs?.includes(one.job))) return;
    await park(issue, head, "its failed jobs failed again when run once more", `${reason}${await details()}`);
  };
}
