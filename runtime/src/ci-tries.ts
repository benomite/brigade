// A red CI counts one try per commit (#5088). The commit a try was counted for is kept in `ci-tries.json` in the
// project's state, so a restart keeps it. A cook that delivers that same commit again costs no try: its result is the
// old one. The commit's failed jobs run again once; if they fail again, no cook can fix it by delivering it again, so
// the ticket is parked for the supervisor with the cause, never for the chef.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LABELS, type Issue, type PullRequest } from "./kitchen/decide.ts";
import type { Gestures, Gh } from "./kitchen/github.ts";

// `jobs`: the failed jobs run again, so a turn that still reads them knows the new attempt has not shown yet.
type Counted = { head: string; jobs?: number[] };
type Deps = { file: string; gh: Gh; repo: string; act: Pick<Gestures, "labels" | "comment">; log: (line: string) => void };

const FAILED = new Set(["failure", "timed_out", "cancelled", "startup_failure", "action_required"]);

// The failed Actions jobs of a commit's latest attempts, each with its workflow run.
async function failedJobs(gh: Gh, repo: string, sha: string): Promise<Array<{ run: number; job: number }>> {
  const runs = (JSON.parse(await gh(["api", `repos/${repo}/commits/${sha}/check-runs?per_page=100`])) as { check_runs: Array<{ conclusion: string | null; html_url: string }> }).check_runs;
  return runs.filter((one) => FAILED.has(one.conclusion ?? "")).flatMap((one) => {
    const found = /\/runs\/(\d+)\/job\/(\d+)/.exec(one.html_url);
    return found === null ? [] : [{ run: Number(found[1]), job: Number(found[2]) }];
  });
}

// A red pull request about to go back to a cook: a new commit goes back with a try counted (`toCook`), as before.
export function ciTries({ file, gh, repo, act, log }: Deps) {
  const read = (): Record<string, Counted | undefined> => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
  const keep = (issue: number, counted: Counted) => writeFileSync(file, JSON.stringify({ ...read(), [issue]: counted }));
  async function park(issue: Issue, head: string, why: string, cause: string) {
    // The next delivery of the same commit, once the supervisor unparks it, gets one more run of its failed jobs.
    keep(issue.number, { head });
    await act.labels(issue.number, [LABELS.parked], [LABELS.inPass, LABELS.taken]);
    await act.comment(issue.number, `Parked for the supervisor: commit ${head.slice(0, 7)} was delivered again unchanged after its CI failed, and ${why}. Its failure already counted one try; delivering it again cannot fix it. Last reason: ${cause}`);
    log(`#${issue.number} parked for the supervisor — commit ${head.slice(0, 7)} delivered again, ${why}`);
  }
  return async function redTry(issue: Issue, pr: PullRequest, reason: string, details: () => Promise<string>, toCook: (details: string) => Promise<void>): Promise<void> {
    const head = pr.head, counted = read()[issue.number];
    if (head === undefined) return toCook(await details());
    // Kept once the try is counted: a send-back that fails is tried again as a new commit's.
    if (counted?.head !== head) return toCook(await details()).then(() => keep(issue.number, { head }));
    const failed = await failedJobs(gh, repo, head);
    if (counted.jobs === undefined) {
      const runs = [...new Set(failed.map((one) => one.run))];
      if (runs.length === 0) return park(issue, head, "it has no failed job to run again", `${reason}${await details()}`);
      try {
        for (const run of runs) await gh(["run", "rerun", String(run), "--failed", "-R", repo]);
      } catch (error) {
        return park(issue, head, `its failed jobs could not run again (${(error as Error).message})`, `${reason}${await details()}`);
      }
      keep(issue.number, { head, jobs: failed.map((one) => one.job) });
      await act.comment(issue.number, `Delivered again with the same commit ${head.slice(0, 7)}, whose CI already failed and counted one try: no try is counted, and its failed jobs run again once.`);
      return log(`#${issue.number} delivered again unchanged — its failed jobs run again`);
    }
    // Still the jobs that were run again: their new attempt has not shown yet.
    if (failed.some((one) => counted.jobs?.includes(one.job))) return;
    await park(issue, head, "its failed jobs failed again when run once more", `${reason}${await details()}`);
  };
}
