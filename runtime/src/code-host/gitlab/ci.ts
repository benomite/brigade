import type { Gl } from "./api.ts";
import { lastLines, type Failure, type Result } from "../github/ci.ts";
import type { Run } from "../host.ts";

export type Pipeline = { id: number; status: string; source?: string; ref?: string; sha?: string; name?: string | null; created_at?: string; updated_at?: string };
export type Job = { id: number; name: string; status?: string; allow_failure?: boolean; started_at?: string | null };
const ACTIVE = new Set(["created", "waiting_for_resource", "preparing", "pending", "running", "scheduled", "canceling"]);
export const isActive = (one: Pipeline) => ACTIVE.has(one.status);
export const pipelineName = (one: Pipeline) => one.name || `pipeline #${one.id}`;

export const runOf = (one: Pipeline): Run => ({
  id: one.id, name: pipelineName(one), event: one.source ?? "pipeline",
  status: isActive(one) ? (one.status === "running" || one.status === "canceling" ? "in_progress" : "queued") : "completed",
  conclusion: isActive(one) ? null : ({ success: "success", manual: "success", failed: "failure", canceled: "cancelled", skipped: "skipped" } as Record<string, string>)[one.status] ?? one.status,
});

export const latestPerSource = (all: Pipeline[]): Pipeline[] => [...new Map([...all].sort((a, b) => a.id - b.id).map((one) => [one.source ?? "", one])).values()].filter((one) => one.status !== "skipped");

export async function pipelinesOf(gl: Gl, repo: string, query: Record<string, string>): Promise<Pipeline[]> {
  const path = gl.project(repo, "/pipelines");
  return (query.per_page === undefined ? await gl.pages({ path, query }) : await gl.call({ path, query })) as Pipeline[];
}

export async function failedJobsOf(gl: Gl, repo: string, pipeline: number): Promise<Job[]> {
  return ((await gl.pages({ path: gl.project(repo, `/pipelines/${pipeline}/jobs`), query: { "scope[]": "failed" } })) as Job[]).filter((job) => job.allow_failure !== true);
}

const failureOf = (one: Pipeline, job: Job): Failure => ({ run: pipelineName(one), job: job.id, name: job.name, steps: [], startedAt: job.started_at ?? null });

export async function resultOf(gl: Gl, repo: string, branch: string, sha: string): Promise<Result> {
  const latest = latestPerSource(await pipelinesOf(gl, repo, { ref: branch, sha }));
  if (latest.length === 0 || latest.some(isActive)) return { state: "waiting", failures: [] };
  const red = latest.filter((one) => one.status === "failed");
  const jobs = await Promise.all(red.map(async (one) => (await failedJobsOf(gl, repo, one.id)).map((job) => failureOf(one, job))));
  return { state: red.length > 0 ? "red" : "green", failures: jobs.flat() };
}

export async function hasRun(gl: Gl, repo: string, branch: string, sha: string): Promise<boolean> {
  return ((await gl.call({ path: gl.project(repo, "/pipelines"), query: { ref: branch, sha, per_page: 1 } })) as Pipeline[]).length > 0;
}

export const traceLines = (raw: string): string[] => raw.replace(/section_(?:start|end):\d+:\S*\r?/g, "").replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").split(/\r?\n/).map((line) => line.trimEnd());
export const traceOf = (gl: Gl, repo: string, job: number): Promise<string> =>
  gl.text({ path: gl.project(repo, `/jobs/${job}/trace`) }).then((raw) => traceLines(raw).join("\n").trim() || "(the trace is empty)", (error: Error) => `(log unreadable: ${error.message.slice(0, 200)})`);

export async function whatFailed(gl: Gl, repo: string, failures: Failure[], mask: (raw: string) => string): Promise<string> {
  const picked = failures.slice(0, 12);
  const lines = await Promise.all(picked.map(async (one) => `- ${one.run} / ${one.name}:\n${lastLines((await traceOf(gl, repo, one.job)).split("\n").filter(Boolean), 15).map((line) => `  ${line.trim()}`).join("\n")}`));
  if (failures.length > picked.length) lines.push(`- ${failures.length - picked.length} more failing job(s) not read: ${failures.slice(12).map((one) => `${one.run} / ${one.name}`).join(", ")}`);
  return mask(lines.join("\n"));
}
