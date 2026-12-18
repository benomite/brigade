// GitLab's CI as the code host reads it: a run is a pipeline, a job is a pipeline job; the pipelines of a commit, the result of an epic branch, and the tail of a failed job's trace (`ci.ts` is GitHub's).
import { failureLines } from "../../failure-lines.ts";
import type { Gl } from "../../kitchen/gitlab.ts";
import type { Failure, Result } from "../github/ci.ts";
import type { Run } from "../host.ts";

export type Pipeline = { id: number; status: string; source?: string; ref?: string; sha?: string; name?: string | null; created_at?: string; updated_at?: string };
export type Job = { id: number; name: string; status?: string; allow_failure?: boolean; started_at?: string | null };
// Still on its way (a retry or a start may follow); `skipped` ran nothing, so it is no result; `manual` waits for a person only after everything else passed.
const ACTIVE = new Set(["created", "waiting_for_resource", "preparing", "pending", "running", "scheduled", "canceling"]);
export const isActive = (one: Pipeline) => ACTIVE.has(one.status);
export const pipelineName = (one: Pipeline) => one.name || `pipeline #${one.id}`;

// A pipeline in the words of a run (`Run` is GitHub's shape): `conclusion` null while it is not over.
export const runOf = (one: Pipeline): Run => ({
  id: one.id, name: pipelineName(one), event: one.source ?? "pipeline",
  status: isActive(one) ? (one.status === "running" || one.status === "canceling" ? "in_progress" : "queued") : "completed",
  conclusion: isActive(one) ? null : ({ success: "success", manual: "success", failed: "failure", canceled: "cancelled", skipped: "skipped" } as Record<string, string>)[one.status] ?? one.status,
});

// The pipelines of a commit, the newest of each source (a push, a merge request, a schedule) in the way GitHub's latest run of each workflow is the verdict; what ran nothing (`skipped`) is left out.
export const latestPerSource = (all: Pipeline[]): Pipeline[] => [...new Map([...all].sort((a, b) => a.id - b.id).map((one) => [one.source ?? "", one])).values()].filter((one) => one.status !== "skipped");

export async function pipelinesOf(gl: Gl, repo: string, query: Record<string, string>): Promise<Pipeline[]> {
  const path = gl.project(repo, "/pipelines");
  return (query.per_page === undefined ? await gl.pages({ path, query }) : await gl.call({ path, query })) as Pipeline[]; // a `per_page` asks the one page of the newest (a branch's whole history is not read)
}

// The jobs that failed in a pipeline (one allowed to fail is no failure).
export async function failedJobsOf(gl: Gl, repo: string, pipeline: number): Promise<Job[]> {
  return ((await gl.pages({ path: gl.project(repo, `/pipelines/${pipeline}/jobs`), query: { "scope[]": "failed" } })) as Job[]).filter((job) => job.allow_failure !== true);
}

const failureOf = (one: Pipeline, job: Job): Failure => ({ run: pipelineName(one), job: job.id, name: job.name, steps: [], startedAt: job.started_at ?? null });

// The result of the commit `sha` of a branch: its latest pipeline of each source, all over; none yet, or one still running, is `waiting`.
export async function resultOf(gl: Gl, repo: string, branch: string, sha: string): Promise<Result> {
  const latest = latestPerSource(await pipelinesOf(gl, repo, { ref: branch, sha }));
  if (latest.length === 0 || latest.some(isActive)) return { state: "waiting", failures: [] };
  const red = latest.filter((one) => one.status === "failed");
  const jobs = await Promise.all(red.map(async (one) => (await failedJobsOf(gl, repo, one.id)).map((job) => failureOf(one, job))));
  return { state: red.length > 0 ? "red" : "green", failures: jobs.flat() };
}

// Whether any pipeline exists for the commit `sha` of a branch: none means nothing ever started one (a project without `.gitlab-ci.yml` has none).
export async function hasRun(gl: Gl, repo: string, branch: string, sha: string): Promise<boolean> {
  return ((await gl.call({ path: gl.project(repo, "/pipelines"), query: { ref: branch, sha, per_page: 1 } })) as Pipeline[]).length > 0;
}

// A job's trace as lines: the runner's colours and the section markers (`section_start:<time>:<name>`) say nothing of the failure.
export const traceLines = (raw: string): string[] => raw.replace(/section_(?:start|end):\d+:\S*\r?/g, "").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").split(/\r?\n/).map((line) => line.trimEnd());
// The tail of a failed job's trace: the failures it holds and its last lines; a trace that cannot be read says why.
export const traceTail = (gl: Gl, repo: string, job: number, lines: number): Promise<string> =>
  gl.text({ path: gl.project(repo, `/jobs/${job}/trace`) }).then((raw) => failureLines(traceLines(raw).filter(Boolean), lines) || "(the trace is empty)", (error: Error) => `(log unreadable: ${error.message.slice(0, 200)})`);

// What failed, for a ticket's body: each failing job with the tail of its trace, at most 12 jobs (what is cut is said).
export async function whatFailed(gl: Gl, repo: string, failures: Failure[], mask: (raw: string) => string): Promise<string> {
  const picked = failures.slice(0, 12);
  const lines = await Promise.all(picked.map(async (one) => `- ${one.run} / ${one.name}:\n${(await traceTail(gl, repo, one.job, 15)).split("\n").map((line) => `  ${line.trim()}`).join("\n")}`));
  if (failures.length > picked.length) lines.push(`- ${failures.length - picked.length} more failing job(s) not read: ${failures.slice(12).map((one) => `${one.run} / ${one.name}`).join(", ")}`);
  return mask(lines.join("\n"));
}
