// The code host, GitLab's CI half: pipelines as the checks of a commit, through the REST transport (`kitchen/gitlab.ts`; the words are in `host.ts`, GitLab's reading in `docs/seams.md`).
import type { Gl } from "../../kitchen/gitlab.ts";
import { failedJobsOf, hasRun, isActive, latestPerSource, pipelineName, pipelinesOf, resultOf, runOf, traceTail, whatFailed, type Pipeline } from "./ci.ts";
import type { Checks } from "../../kitchen/decide.ts";
import type { CodeHost } from "../host.ts";

export { hasRun, resultOf, whatFailed };
export type GitlabCi = Pick<CodeHost, "runs" | "cancelRun" | "rerunFailed" | "failedJobs" | "failedLogs">;

// One verdict for the pipelines of a commit: the latest of each source decides; any still running is `pending` (and says a pipeline is running); no pipeline (no `.gitlab-ci.yml`) is `none`. `failed` names the failing jobs of the failed pipelines; `redAt`, when the last red one ended.
export function checksOf(pipelines: Pipeline[], failed: string[] = []): { checks: Checks; failing: string[]; suite?: boolean; redAt?: number } {
  const latest = latestPerSource(pipelines);
  if (latest.some(isActive)) return { checks: "pending", failing: [], suite: true };
  if (latest.length === 0) return { checks: "none", failing: [] };
  const red = latest.filter((one) => one.status === "failed" || one.status === "canceled"), redAt = Math.max(...red.map((one) => Date.parse(one.updated_at ?? "")));
  return red.length > 0 ? { checks: "failure", failing: failed.length > 0 ? failed : red.map(pipelineName), ...(redAt > 0 ? { redAt } : {}) } : { checks: "success", failing: [] };
}

export function gitlabCi(gl: Gl, repo: string): GitlabCi {
  const commit = async (ref: string) => ((await gl.call({ path: gl.project(repo, `/repository/commits/${encodeURIComponent(ref)}`) })) as { id: string }).id;
  const failedOf = async (sha: string) => (await Promise.all(latestPerSource(await pipelinesOf(gl, repo, { sha })).filter((one) => one.status === "failed").map(async (one) => (await failedJobsOf(gl, repo, one.id)).map((job) => ({ pipeline: one, job }))))).flat();
  return {
    runs: (sha) => pipelinesOf(gl, repo, { sha }).then((all) => all.map(runOf), () => []),
    cancelRun: async (run) => { await gl.call({ method: "POST", path: gl.project(repo, `/pipelines/${run}/cancel`) }).catch(() => ""); },
    rerunFailed: async (run) => { await gl.call({ method: "POST", path: gl.project(repo, `/pipelines/${run}/retry`) }); },
    failedJobs: async (sha) => (await failedOf(sha)).map(({ pipeline, job }) => ({ run: pipeline.id, job: job.id })),
    failedLogs: async (delivery, max = 5, lines = 40) => {
      const sha = typeof delivery === "string" ? await commit(delivery) : ((await gl.call({ path: gl.project(repo, `/merge_requests/${delivery}`) })) as { sha: string }).sha;
      if (typeof delivery === "string") {
        const all = latestPerSource(await pipelinesOf(gl, repo, { sha }));
        if (all.length === 0 || all.some(isActive)) throw new Error(`the result of ${delivery} is missing or unfinished`);
      }
      return Promise.all((await failedOf(sha)).slice(0, max).map(async ({ job }) => ({ name: job.name, log: await traceTail(gl, repo, job.id, lines) })));
    },
  };
}

// What the supervisor sees of the base branch: the last finished pipeline of each source, the last commit and what it ran (or that it ran nothing, and why), and the failing jobs with the tail of their traces.
export async function baseFacts(gl: Gl, repo: string, base: string, mask: (raw: string) => string): Promise<string> {
  const unread = (error: Error) => `could not be read: ${error.message.slice(0, 200)}`;
  const finished = await pipelinesOf(gl, repo, { ref: base, per_page: "100" }).then((all) => latestPerSource(all.filter((one) => !isActive(one))), unread);
  const line = (one: Pipeline) => `${pipelineName(one)} (${one.source ?? "pipeline"}${one.sha ? ` ${one.sha.slice(0, 8)}` : ""}) : ${runOf(one).conclusion}${one.updated_at ? ` à ${one.updated_at}` : ""}`;
  const runs = typeof finished === "string" ? finished : finished.map(line).join("\n") || "aucun run terminé";
  const last = await gl.call({ path: gl.project(repo, "/repository/commits"), query: { ref_name: base, per_page: 1 } }).then((all) => (all as Array<{ id: string; committed_date?: string; created_at?: string }>)[0], unread);
  let head: string;
  if (typeof last === "string") head = last;
  else if (!last) head = "dernière fusion : inconnue";
  else {
    const date = last.committed_date ?? last.created_at ?? "inconnue", sha = last.id.slice(0, 8);
    const ran = await pipelinesOf(gl, repo, { sha: last.id }).then((all) => latestPerSource(all), unread);
    const ci = typeof ran === "string" || ran.length > 0 ? null : await gl.call({ path: gl.project(repo, "/repository/files/.gitlab-ci.yml"), query: { ref: base } }).then(() => true, (error: Error) => (/404/.test(error.message) ? false : unread(error)));
    const shown = typeof ran === "string" ? ran
      : ran.length > 0 ? ran.map((one) => `${pipelineName(one)} [${one.source ?? "pipeline"}] : ${runOf(one).conclusion ?? `${one.status}, not finished`}`).join("; ")
      : ci === false ? `no pipeline is expected for this commit: ${base} has no .gitlab-ci.yml, so the project runs no CI; the merge request's result is the verdict`
      : `expected pipeline missing: NO pipeline exists for it: GitLab CI did not run on this commit; the pipelines above are older and say nothing about it${typeof ci === "string" ? ` (${ci})` : ""}`;
    head = `dernière fusion : ${date}\npipeline(s) du dernier commit ${sha} : ${shown}`;
  }
  // The kitchen holds the token, the cook and the supervisor do not: it reads the failing jobs and the tail of their traces for them.
  const reads = typeof finished === "string" ? [] : await Promise.all(finished.filter((one) => one.status === "failed").map((one) => failedJobsOf(gl, repo, one.id).then((jobs) => ({ failures: jobs.map((job) => ({ run: pipelineName(one), job: job.id, name: job.name })), note: jobs.length > 0 ? "" : `- ${pipelineName(one)}: failed, no job failed, so there is no job trace to read (the pipeline itself did not start)` }), (error: Error) => ({ failures: [], note: `- ${pipelineName(one)}: failed, its jobs could not be read: ${error.message.slice(0, 200)}` }))));
  const failing = reads.flatMap((one) => one.failures), notes = reads.map((one) => one.note).filter(Boolean);
  const failed = failing.length > 0 || notes.length > 0 ? `\nfailing jobs of those pipelines, with the tail of their traces (put it in a repair-main ticket's body):\n${[failing.length > 0 ? await whatFailed(gl, repo, failing, mask) : "", ...notes].filter(Boolean).join("\n")}` : "";
  return `derniers pipelines de la branche, un par source :\n${runs}\n${head}${failed}`;
}
