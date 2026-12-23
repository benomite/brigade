// Why no app was published for hours while main moved: the ticket the kitchen gets (workflow publier-app-retard).
//
//   jq -n '{now, private, release, runs}' | node scripts/app-release/diagnosis.ts
//
// stdin: the facts the workflow read on GitHub — the time, whether the repository is private, the latest published
// `app-v*` release (`gh release list --json tagName,publishedAt`) and the publier-app runs of main since it
// (`gh run list --json databaseId,url,headSha,createdAt,status,conclusion,attempt`), each with the jobs of its latest
// attempt (`repos/<repo>/actions/runs/<id>/jobs`). stdout: `{key, title, body}` when a ticket is due, nothing otherwise.
import { readFileSync } from "node:fs";

export type Job = {
  id?: number; name: string; status: string; conclusion: string | null; runner_name?: string | null; labels?: string[];
  created_at?: string; html_url?: string; steps?: Array<{ name: string; conclusion: string | null }>;
};
export type Run = { databaseId: number; url: string; headSha: string; createdAt: string; status: string; conclusion: string | null; attempt: number; jobs: Job[] };
export type Facts = { now: string; private: boolean; release: { tagName: string; publishedAt: string } | null; runs: Run[] };
export type Ticket = { key: string; title: string; body: string };

// How long main may wait for its app before the kitchen is told.
export const HOURS_BEFORE_TICKET = 3;
export const TITLE_PREFIX = "publier-app: main was not published for";

type Why = { kind: "no-runner" | "waiting" | "build" | "other"; text: string; step?: string };

// Why a job of a run did not succeed, or undefined when it succeeded, was skipped or is still running on its runner.
export function why(job: Job): Why | undefined {
  if (job.status === "queued" || job.status === "waiting" || job.status === "pending") return { kind: "waiting", text: `waiting for a runner since ${when(job.created_at)}` };
  if (job.status !== "completed" || job.conclusion === "success" || job.conclusion === "skipped" || job.conclusion === "neutral") return undefined;
  if ((job.runner_name ?? "") === "") return { kind: "no-runner", text: "no runner was assigned: GitHub gave the job no machine, none of its steps ran" };
  const step = job.steps?.find((one) => one.conclusion === "failure" || one.conclusion === "cancelled" || one.conclusion === "timed_out")?.name;
  const at = step === undefined ? "" : ` at step \`${step}\``;
  if (job.conclusion === "failure") return { kind: "build", text: `a build error${at}, on runner \`${job.runner_name}\``, step };
  return { kind: "other", text: `${job.conclusion ?? job.status}${at}, on runner \`${job.runner_name}\``, step };
}

// A run that tried to publish: the decider said the app changed, so the jobs after it were not all skipped.
const tried = (run: Run) => run.jobs.some((job) => job.name !== "decider" && !(job.status === "completed" && job.conclusion === "skipped"));
// The alert job reports, it never publishes.
const failing = (run: Run) => run.jobs.filter((job) => job.name !== "alerter").flatMap((job) => { const w = why(job); return w === undefined ? [] : [{ job, why: w }]; });
const when = (iso?: string) => (iso === undefined ? "an unknown time" : `${iso.slice(0, 16).replace("T", " ")} UTC`);
const short = (sha: string) => sha.slice(0, 7);

export function diagnose(facts: Facts): Ticket | undefined {
  const since = facts.release?.publishedAt ?? "";
  const runs = facts.runs.filter((run) => run.createdAt > since && tried(run)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const oldest = runs.at(-1);
  if (oldest === undefined) return undefined;
  const waited = Date.parse(facts.now) - Date.parse(since === "" ? oldest.createdAt : since);
  if (Date.parse(facts.now) - Date.parse(oldest.createdAt) < HOURS_BEFORE_TICKET * 3_600_000) return undefined;
  const latest = runs.find((run) => failing(run).length > 0);
  if (latest === undefined) return undefined;
  // The newest run is still building with nothing failing yet: it may publish, wait for it.
  if (runs[0] !== latest && runs[0]?.status !== "completed") return undefined;
  const failures = failing(latest);
  const hours = Math.floor(waited / 3_600_000);
  const history = (name: string, kind: Why["kind"]) => runs.filter((run) => failing(run).some((one) => one.job.name === name && one.why.kind === kind)).length;
  const runsOn = (job: Job) => (job.labels?.length ? ` (runs-on \`${job.labels.join(", ")}\`)` : "");
  const what = failures.map(({ job, why: w }) => `- \`${job.name}\`${runsOn(job)}: ${w.text}${job.html_url ? ` — ${job.html_url}` : ""}. The same in ${history(job.name, w.kind)} of the ${runs.length} runs since the last publication.`);
  const tries = runs.map((run) => {
    const reruns = run.attempt - 1;
    const state = run.status === "completed" ? (run.conclusion ?? "completed") : run.status;
    return `- ${run.url} on \`${short(run.headSha)}\`, started ${when(run.createdAt)}: ${run.attempt} attempt${run.attempt > 1 ? "s" : ""} (${reruns === 0 ? "no rerun" : `${reruns} rerun${reruns > 1 ? "s" : ""}`}), ${state}.`;
  });
  const steps = failures.map(({ job, why: w }) => {
    if (w.kind === "no-runner" || w.kind === "waiting") {
      return `- \`${job.name}\`: a rerun does not bring a runner GitHub does not have. Move the job to a runner label GitHub serves now (\`runs-on\` of \`${job.name}\` in \`.github/workflows/publier-app.yml\`), keeping what it builds, and check that label's queue time on a recent run of another workflow.`;
    }
    const log = job.id === undefined ? "" : ` (\`gh run view --job ${job.id} --log-failed\`)`;
    return `- \`${job.name}\`: read the log of ${w.step === undefined ? "the job" : `the step \`${w.step}\``}${log} and fix the build in the repository, then a merge to main publishes the app.`;
  });
  const free = facts.private ? [] : ["The repository is public: its GitHub Actions minutes are free and unlimited, no billing, quota or spending limit is involved."];
  const body = [
    `No app was published ${facts.release === null ? "yet" : `since \`${facts.release.tagName}\` (${when(facts.release.publishedAt)})`}, ${hours} hours ago, while main moved: ${runs.length} run${runs.length > 1 ? "s" : ""} of publier-app tried to publish it. No installed app gets main's changes until one does.`,
    `## What fails\n\nThe latest run that failed: ${latest.url} (attempt ${latest.attempt}), on \`${short(latest.headSha)}\`.\n\n${what.join("\n")}`,
    `## What was already tried\n\n${tries.join("\n")}`,
    `## What to do\n\n${steps.join("\n")}\n\n${[...free, "No human gesture is needed: the fix is a change in this repository, made by the kitchen."].join(" ")}`,
  ];
  const key = `${latest.databaseId}.${latest.attempt}:${failures.map(({ job, why: w }) => `${job.name}=${w.kind}`).join(",")}`;
  const summary = failures.map(({ job, why: w }) => `${job.name} ${w.kind === "no-runner" || w.kind === "waiting" ? "got no runner" : w.kind === "build" ? "failed to build" : `was ${job.conclusion}`}`).join(", ");
  return { key, title: `${TITLE_PREFIX} ${hours} hours, ${summary}`, body: `${body.join("\n\n")}\n\n<!-- publier-app-diagnosis: ${key} -->` };
}

if (import.meta.main) {
  const ticket = diagnose(JSON.parse(readFileSync(0, "utf8")) as Facts);
  if (ticket !== undefined) process.stdout.write(`${JSON.stringify(ticket)}\n`);
}
