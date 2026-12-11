// The CI result of an epic's branch. A red `epic/<n>` opens one repair ticket, a child of the epic at `prio:0`,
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
export type Step = { name: string; conclusion: string | null; status?: string };
export type Failure = { run: string; job: number; name: string; steps?: Step[]; startedAt?: string | null };
export type JobRow = { id: number; name: string; conclusion: string | null; steps?: Step[]; started_at?: string | null };
// The failing jobs of a run, with the steps GitHub lists for each (a job of a reusable workflow is `<caller job> / <called job>`).
export const failingJobs = (run: string, jobs: JobRow[]): Failure[] => jobs.filter((job) => ["failure", "timed_out"].includes(job.conclusion ?? "")).map((job) => ({ run, job: job.id, name: job.name, steps: job.steps ?? [], startedAt: job.started_at ?? null }));
export type Result = { state: "green" | "red" | "waiting"; failures: Failure[] };
type Run = { id: number; workflow_id: number; name: string; status: string; conclusion: string | null };

// The result of the commit `sha` of a branch: its latest run of each workflow, all over; none yet, or one still running, is `waiting`.
export async function resultOf(gh: Gh, repo: string, branch: string, sha: string): Promise<Result> {
  const { workflow_runs } = JSON.parse(await gh(["api", `repos/${repo}/actions/runs?branch=${branch}&head_sha=${sha}&per_page=50`])) as { workflow_runs: Run[] };
  const latest = [...new Map([...workflow_runs].reverse().map((run) => [run.workflow_id, run])).values()];
  if (latest.length === 0 || latest.some((run) => run.status !== "completed")) return { state: "waiting", failures: [] };
  const red = latest.filter((run) => ["failure", "timed_out", "startup_failure"].includes(run.conclusion ?? ""));
  const jobs = await Promise.all(red.map(async (run) => failingJobs(run.name, (JSON.parse(await gh(["api", `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`])) as { jobs: JobRow[] }).jobs)));
  return { state: red.length > 0 ? "red" : "green", failures: jobs.flat() };
}

// Whether any workflow has a run for the commit `sha` of a branch: none means nothing ever started one.
export async function hasRun(gh: Gh, repo: string, branch: string, sha: string): Promise<boolean> {
  return (JSON.parse(await gh(["api", `repos/${repo}/actions/runs?branch=${branch}&head_sha=${sha}&per_page=1`])) as { workflow_runs: Run[] }).workflow_runs.length > 0;
}

// What a failing job says: its steps with their conclusions, then its failures with their lines (the duration guard's slow test and limit), else the last lines of its log.
// A log that cannot be had says why (the HTTP status, the job never started) and gives the job's annotations and check-run output.
// When `gh` cannot follow GitHub's redirect to the log blob, the redirect is followed here with the station's own network stack, and a failure is told whole (status, or the network error and its cause).
export type Fetcher = (url: string, init: { redirect?: "manual"; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;
export async function blobLog(gh: Gh, repo: string, job: number, fetcher: Fetcher = fetch): Promise<string> {
  const token = (await gh(["auth", "token"])).trim();
  // A fetch cut by its own timeout reads "Request was cancelled": the message names the timeout instead, so it is not taken for a refusal.
  const refuse = (what: string, error: unknown, signal?: AbortSignal) => { if (signal?.aborted) return new Error(`${what}: timed out after ${what.startsWith("GET api") ? 30 : 120} s (no answer, not a refusal)`); const e = error as Error & { cause?: { code?: string; message?: string } }; return new Error(`${what}: ${e.message}${e.cause ? ` (${[e.cause.code, e.cause.message].filter(Boolean).join(" ")})` : ""}`); };
  // A signed blob URL can be refused (403) for a reason its answer names (clock, expired signature): each try asks for a fresh redirect, and the last refusal is told with the blob's own error code and message.
  let refused = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const apiSignal = AbortSignal.timeout(30_000);
    const api = await fetcher(`https://api.github.com/repos/${repo}/actions/jobs/${job}/logs`, { redirect: "manual", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "brigade" }, signal: apiSignal }).catch((error) => { throw refuse("GET api.github.com logs", error, apiSignal); });
    const target = api.headers.get("location");
    if (target === null) { if (!api.ok) throw new Error(`GET api.github.com logs: HTTP ${api.status}`); return api.text(); }
    const host = new URL(target).host;
    const blobSignal = AbortSignal.timeout(120_000);
    const blob = await fetcher(target, { headers: { Accept: "*/*", "User-Agent": "brigade" }, signal: blobSignal }).catch((error) => { throw refuse(`GET ${host}`, error, blobSignal); });
    if (blob.ok) return blob.text();
    const code = blob.headers.get("x-ms-error-code");
    const said = (await blob.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 300);
    refused = `GET ${host}: HTTP ${blob.status}${code ? ` ${code}` : ""}${said ? ` ${said}` : ""} (server date ${blob.headers.get("date") ?? "?"}, station date ${new Date().toUTCString()})`;
    if (blob.status !== 403) break;
  }
  throw new Error(refused);
}

export async function whatFailed(gh: Gh, repo: string, failures: Failure[], mask: (raw: string) => string, fetcher?: Fetcher): Promise<string> {
  // A whole job log ends with the post-job steps (`Post Run actions/checkout`, `Post job cleanup.`, orphan processes): they say nothing of the failure, so the tail is read before them. A stderr line that precedes the `##[error]` exit line is part of the tail.
  const tail = (all: string[]) => {
    const stamp = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
    const bare = (line: string) => line.replace(/^\ufeff/, "").replace(stamp, "").trim();
    // The runner's own lines close the failing step; when none is recognised, the last `##[error]` line does. The job's set-up header names `Complete job name: …` too, so only the lines after the last `##[error]` (or after the last step's `##[group]Run`) can close it.
    const lastError = all.reduce((at, line, i) => (/^##\[error\]/.test(bare(line)) ? i : at), -1);
    const lastRun = all.reduce((at, line, i) => (/^##\[group\]Run /.test(bare(line)) && (lastError < 0 || i < lastError) ? i : at), -1);
    const from = Math.max(lastError, lastRun, 0);
    const found = all.slice(from).findIndex((line, i) => i > 0 && /^(##\[group\]Post |Post job cleanup\.?|Cleaning up orphan processes|Evaluate and set job outputs|##\[group\]Complete job|Complete job$)/.test(bare(line)));
    const post = found > 0 ? from + found : lastError >= 0 ? lastError + 1 : -1;
    const cut = post > 0 && all.slice(0, post).some((line) => line.trim() !== "") ? all.slice(0, post) : all;
    // The failing step's own output starts at its `##[group]Run` line, not at the job's set-up header.
    const log = lastRun >= 0 && lastRun < cut.length ? cut.slice(lastRun) : cut;
    // A Playwright `github` reporter annotation is one `##[error]` line whose newlines are `%0A`: it is given whole (message, Locator, Expected/Received, code frame), once per failing test, however often the log repeats it.
    const decode = (text: string) => text.replace(/%0D/gi, "").replace(/%0A/gi, "\n").replace(/%25/g, "%");
    const annotations = new Map<string, string[]>();
    const rest = log.filter((line) => {
      const text = bare(line);
      if (!/^##\[error\]\s*\d+\) /.test(text)) return true;
      const [head = "", ...body] = decode(text.replace(/^##\[error\]\s*/, "")).split("\n");
      const full = [`##[error] ${head.trim()}`, ...body.filter((one) => one.trim() !== "").map((one) => `  ${one.trimEnd()}`)].slice(0, 40);
      const key = head.trim();
      if (!annotations.has(key) || full.length > (annotations.get(key) as string[]).length) annotations.set(key, full);
      return false;
    });
    const whole = [...annotations.values()].flat();
    const tests = failureBlocks(rest, 3).filter((line) => !/^##\[error\]/.test(bare(line)));
    if (whole.length > 0) return [...failureBlocks(rest, 3).slice(0, 10), ...whole.slice(0, 160)];
    return tests.length > 0 ? failureBlocks(log, 3).slice(0, 20) : failureLines(log.filter(Boolean), 15).split("\n");
  };
  // Every red run is read: the cap is per run (3 jobs), then 12 jobs in all, taken run by run in turn so that no run's failure is dropped for the sake of another's; what is cut is said.
  const perRun = new Map<string, Failure[]>();
  for (const one of failures) perRun.set(one.run, [...(perRun.get(one.run) ?? []), one]);
  const picked: Failure[] = [];
  for (let round = 0; round < 3; round++) for (const jobs of perRun.values()) if (jobs[round] && picked.length < 12) picked.push(jobs[round] as Failure);
  const cut = failures.length - picked.length;
  const lines = await Promise.all(picked.map(async (one) => {
    const steps = one.steps ?? [];
    const ran = steps.filter((step) => step.conclusion !== null && step.conclusion !== "skipped");
    const stepLine = steps.length > 0 ? `steps: ${steps.map((step) => `${step.name} ${step.conclusion ?? step.status ?? "?"}`).join("; ")}` : "steps: none listed by GitHub";
    const strip = (raw: string) => raw.split("\n").map((line) => line.replace(/^[^\t]*\t[^\t]*\t/, ""));
    const reasons: string[] = [];
    // A failed fetch of the log blob reads `Get "<very long URL>": <cause>`: the cause goes first, so a reader that cuts the line short still sees it.
    const why = (via: string, error: Error) => { const cause = /^[^]*?"\s*:\s*([^"]+)$/.exec(error.message.trim())?.[1]; return `${cause ? `${cause.trim()} (` : ""}${via}: ${error.message}${cause ? ")" : ""}`; };
    let log = await gh(["run", "view", "--job", String(one.job), "-R", repo, "--log-failed"]).then(strip, (error: Error) => { reasons.push(why("gh run view --log-failed", error)); return [] as string[]; });
    if (log.filter(Boolean).length === 0) {
      if (reasons.length === 0) reasons.push("gh run view --log-failed returned an empty log");
      log = await gh(["api", `repos/${repo}/actions/jobs/${one.job}/logs`]).then((raw) => raw.split("\n"), (error: Error) => { reasons.push(why("logs API", error)); return [] as string[]; });
    }
    if (log.filter(Boolean).length === 0) log = await blobLog(gh, repo, one.job, fetcher).then((raw) => strip(raw), (error: Error) => { reasons.push(`direct fetch: ${error.message}`); return [] as string[]; });
    if (log.filter(Boolean).length > 0) return `- ${one.run} / ${one.name}:\n${[`  ${stepLine}`, ...tail(log).map((line) => `  ${line.trim()}`)].join("\n")}`;
    const never = ran.length === 0 ? `the job never started (no step ran${one.startedAt ? "" : ", no start time"}): it waited for or was refused its environment approval, or the runner never came; ` : "";
    const notes = await gh(["api", `repos/${repo}/check-runs/${one.job}/annotations?per_page=100`]).then((out) => (JSON.parse(out) as Array<{ path?: string; message?: string; annotation_level?: string }>).map((note) => `${note.annotation_level ?? "?"}: ${note.path ? `${note.path}: ` : ""}${note.message ?? ""}`.trim()), (error: Error) => [`annotations could not be read: ${error.message.slice(0, 120)}`]);
    const output = await gh(["api", `repos/${repo}/check-runs/${one.job}`]).then((out) => { const o = (JSON.parse(out) as { output?: { title?: string | null; summary?: string | null; text?: string | null } }).output; return [o?.title, o?.summary, o?.text].filter(Boolean).join("\n").split("\n").slice(0, 15); }, (error: Error) => [`check-run output could not be read: ${error.message.slice(0, 120)}`]);
    const body = [stepLine, `no log: ${never}${reasons.join("; ")}`, ...(notes.length > 0 ? ["annotations:", ...notes.slice(0, 15)] : ["annotations: none"]), ...(output.length > 0 && output[0] !== "" ? ["check-run output:", ...output] : ["check-run output: none"])];
    return `- ${one.run} / ${one.name}:\n${body.map((line) => `  ${line.trim()}`).join("\n")}`;
  }));
  if (cut > 0) lines.push(`- ${cut} more failing job(s) not read: ${failures.filter((one) => !picked.includes(one)).map((one) => `${one.run} / ${one.name}`).join(", ")}`);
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
