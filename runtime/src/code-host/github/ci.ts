import type { Gh } from "./gh.ts";
export type Step = { name: string; conclusion: string | null; status?: string };
export type Failure = { run: string; job: number; name: string; steps?: Step[]; startedAt?: string | null };
export type JobRow = { id: number; name: string; conclusion: string | null; steps?: Step[]; started_at?: string | null };
const playedAStep = (job: JobRow): boolean => (job.steps ?? []).some((step) => !["skipped", null].includes(step.conclusion));
const failureOf = (run: string, job: JobRow): Failure => ({ run, job: job.id, name: job.name, steps: job.steps ?? [], startedAt: job.started_at ?? null });
export const failingJobs = (run: string, jobs: JobRow[]): Failure[] => jobs.filter((job) => ["failure", "timed_out"].includes(job.conclusion ?? "")).map((job) => failureOf(run, job));
export const startedFailingJobs = (run: string, jobs: JobRow[]): Failure[] => jobs.filter((job) => ["failure", "timed_out"].includes(job.conclusion ?? "") || (job.conclusion === "cancelled" && playedAStep(job))).map((job) => failureOf(run, job));
export type Result = { state: "green" | "red" | "waiting"; failures: Failure[] };
type Run = { id: number; workflow_id: number; name: string; status: string; conclusion: string | null };

export async function resultOf(gh: Gh, repo: string, branch: string, sha: string): Promise<Result> {
  const { workflow_runs } = JSON.parse(await gh(["api", `repos/${repo}/actions/runs?branch=${branch}&head_sha=${sha}&per_page=50`])) as { workflow_runs: Run[] };
  const latest = [...new Map([...workflow_runs].reverse().map((run) => [run.workflow_id, run])).values()];
  if (latest.length === 0 || latest.some((run) => run.status !== "completed")) return { state: "waiting", failures: [] };
  const red = latest.filter((run) => ["failure", "timed_out", "startup_failure"].includes(run.conclusion ?? ""));
  const jobs = await Promise.all(red.map(async (run) => failingJobs(run.name, (JSON.parse(await gh(["api", `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`])) as { jobs: JobRow[] }).jobs)));
  return { state: red.length > 0 ? "red" : "green", failures: jobs.flat() };
}

export const hasRun = async (gh: Gh, repo: string, branch: string, sha: string): Promise<boolean> => (JSON.parse(await gh(["api", `repos/${repo}/actions/runs?branch=${branch}&head_sha=${sha}&per_page=1`])) as { workflow_runs: Run[] }).workflow_runs.length > 0;

export const lastLines = (lines: readonly string[], n: number): string[] =>
  [...(lines.length > n ? [`… (${lines.length - n} earlier lines)`] : []), ...lines.slice(-n)].map((line) => (line.length > 300 ? `${line.slice(0, 150)}…${line.slice(-149)}` : line));

export type Fetcher = (url: string, init: { redirect?: "manual"; headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;
export async function blobLog(gh: Gh, repo: string, job: number, fetcher: Fetcher = fetch): Promise<string> {
  const token = (await gh(["auth", "token"])).trim();
  const refuses = (what: string, error: unknown, signal?: AbortSignal) => { if (signal?.aborted) return new Error(`${what}: timed out after ${what.startsWith("GET api") ? 30 : 120} s (no answer, not a refusal)`); const e = error as Error & { cause?: { code?: string; message?: string } }; return new Error(`${what}: ${e.message}${e.cause ? ` (${[e.cause.code, e.cause.message].filter(Boolean).join(" ")})` : ""}`); };
  let refused = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const apiSignal = AbortSignal.timeout(30_000);
    const api = await fetcher(`https://api.github.com/repos/${repo}/actions/jobs/${job}/logs`, { redirect: "manual", headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "brigade" }, signal: apiSignal }).catch((error) => { throw refuses("GET api.github.com logs", error, apiSignal); });
    const target = api.headers.get("location");
    if (target === null) { if (!api.ok) throw new Error(`GET api.github.com logs: HTTP ${api.status}`); return api.text(); }
    const host = new URL(target).host;
    const blobSignal = AbortSignal.timeout(120_000);
    const blob = await fetcher(target, { headers: { Accept: "*/*", "User-Agent": "brigade" }, signal: blobSignal }).catch((error) => { throw refuses(`GET ${host}`, error, blobSignal); });
    if (blob.ok) return blob.text();
    const code = blob.headers.get("x-ms-error-code");
    const said = (await blob.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 300);
    refused = `GET ${host}: HTTP ${blob.status}${code ? ` ${code}` : ""}${said ? ` ${said}` : ""} (server date ${blob.headers.get("date") ?? "?"}, station date ${new Date().toUTCString()})`;
    if (blob.status !== 403) break;
  }
  throw new Error(refused);
}

export async function whatFailed(gh: Gh, repo: string, failures: Failure[], mask: (raw: string) => string, fetcher?: Fetcher): Promise<string> {
  const tail = (all: string[]) => {
    const stamp = /^\d{4}-\d\d-\d\dT[\d:.]+Z /;
    const bare = (line: string) => line.replace(/^\ufeff/, "").replace(stamp, "").trim();
    const lastError = all.reduce((at, line, i) => (/^##\[error\]/.test(bare(line)) ? i : at), -1);
    const lastRun = all.reduce((at, line, i) => (/^##\[group\]Run /.test(bare(line)) && (lastError < 0 || i < lastError) ? i : at), -1);
    const from = Math.max(lastError, lastRun, 0);
    const found = all.slice(from).findIndex((line, i) => i > 0 && /^(##\[group\]Post |Post job cleanup\.?|Cleaning up orphan processes|Evaluate and set job outputs|##\[group\]Complete job|Complete job$)/.test(bare(line)));
    const post = found > 0 ? from + found : lastError >= 0 ? lastError + 1 : -1;
    const cut = post > 0 && all.slice(0, post).some((line) => line.trim() !== "") ? all.slice(0, post) : all;
    const log = lastRun >= 0 && lastRun < cut.length ? cut.slice(lastRun) : cut;
    return lastLines(log.filter(Boolean), 30);
  };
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
    const why = (via: string, error: Error) => { const cause = /^[^]*?"\s*:\s*([^"]+)$/.exec(error.message.trim())?.[1]; return `${cause ? `${cause.trim()} (` : ""}${via}: ${error.message}${cause ? ")" : ""}`; };
    let log = await gh(["run", "view", "--job", String(one.job), "-R", repo, "--log-failed"]).then(strip, (error: Error) => { reasons.push(why("gh run view --log-failed", error)); return [] as string[]; });
    const empty = () => log.filter(Boolean).length === 0;
    if (empty()) {
      if (reasons.length === 0) reasons.push("gh run view --log-failed returned an empty log");
      log = await gh(["api", `repos/${repo}/actions/jobs/${one.job}/logs`]).then((raw) => raw.split("\n"), (error: Error) => { reasons.push(why("logs API", error)); return [] as string[]; });
    }
    if (empty()) log = await blobLog(gh, repo, one.job, fetcher).then(strip, (error: Error) => { reasons.push(`direct fetch: ${error.message}`); return [] as string[]; });
    if (!empty()) return `- ${one.run} / ${one.name}:\n${[`  ${stepLine}`, ...tail(log).map((line) => `  ${line.trim()}`)].join("\n")}`;
    const never = ran.length === 0 ? `the job never started (no step ran${one.startedAt ? "" : ", no start time"}): it waited for or was refused its environment approval, or the runner never came; ` : "";
    const notes = await gh(["api", `repos/${repo}/check-runs/${one.job}/annotations?per_page=100`]).then((out) => (JSON.parse(out) as Array<{ path?: string; message?: string; annotation_level?: string }>).map((note) => `${note.annotation_level ?? "?"}: ${note.path ? `${note.path}: ` : ""}${note.message ?? ""}`.trim()), (error: Error) => [`annotations could not be read: ${error.message.slice(0, 120)}`]);
    const output = await gh(["api", `repos/${repo}/check-runs/${one.job}`]).then((out) => { const o = (JSON.parse(out) as { output?: { title?: string | null; summary?: string | null; text?: string | null } }).output; return [o?.title, o?.summary, o?.text].filter(Boolean).join("\n").split("\n").slice(0, 15); }, (error: Error) => [`check-run output could not be read: ${error.message.slice(0, 120)}`]);
    const body = [stepLine, `no log: ${never}${reasons.join("; ")}`, ...(notes.length > 0 ? ["annotations:", ...notes.slice(0, 15)] : ["annotations: none"]), ...(output.length > 0 && output[0] !== "" ? ["check-run output:", ...output] : ["check-run output: none"])];
    return `- ${one.run} / ${one.name}:\n${body.map((line) => `  ${line.trim()}`).join("\n")}`;
  }));
  if (cut > 0) lines.push(`- ${cut} more failing job(s) not read: ${failures.filter((one) => !picked.includes(one)).map((one) => `${one.run} / ${one.name}`).join(", ")}`);
  return mask(lines.join("\n"));
}
