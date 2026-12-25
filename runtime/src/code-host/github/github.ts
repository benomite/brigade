// The code host, GitHub's: branches, pull requests, Actions runs and the checks of a commit, through `gh` (the words are in `host.ts`).
import { inert } from "../../chef-approval.ts";
import { failingJobs, type Failure, type JobRow, hasRun, resultOf, whatFailed } from "./ci.ts";
import { previousReport } from "./previous-report.ts";
import { pullsText } from "./remote-state.ts";
import { baseWorkflows, latestCommitRuns, readHead, workflowOf, type BranchRun, type LocalFiles } from "./head-runs.ts";
import type { Checks, PullRequest } from "../../kitchen/decide.ts";
import { linksOf } from "../links.ts";
import type { Gh } from "./gh.ts";
import type { CodeHost, Run } from "../host.ts";
import { epicBody, ticketRef, type TicketsAt } from "../gitlab/gitlab.ts";

// A ticket's branch names no code host. Branches made before #6342 ended in `-github`: still the ticket's, while a pull request is open on one.
export const branchOf = (issue: number) => `cook/${issue}`;
export const cookedIssueOfBranch = (branch: string) => /^cook\/(\d+)(?:-github)?$/.exec(branch)?.[1];
export const issueOfBranch = (branch: string) => cookedIssueOfBranch(branch) ?? /^epic\/(\d+)$/.exec(branch)?.[1];

// The open pull requests with their checks: the part of the turn's GraphQL query that is the code host's.
export const OPEN_PRS_QUERY = `pullRequests(states: OPEN, first: 100) { nodes { number headRefName headRefOid mergeable commits(last: 1) { nodes { commit { checkSuites(first: 20) { nodes { status app { slug } } } statusCheckRollup { state contexts(first: 60) { nodes { __typename ... on CheckRun { name conclusion status completedAt } ... on StatusContext { context state createdAt } } } } } } } } }`;
type Context = { __typename: string; name?: string; conclusion?: string | null; status?: string; context?: string; state?: string; completedAt?: string | null; createdAt?: string };
type Suite = { status: string; app: { slug: string } | null };
export type RawPr = { number: number; headRefName: string; headRefOid?: string; mergeable: string; commits: { nodes: Array<{ commit: { checkSuites?: { nodes: Suite[] }; statusCheckRollup: { state: string; contexts: { nodes: Context[] } } | null } }> } };
const FAILED = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "STARTUP_FAILURE", "ACTION_REQUIRED", "ERROR"]);
// A workflow still running is pending even when every check it has created so far is green: jobs that wait on
// another job's output (a planned matrix) appear only later. Other apps' suites can stay queued forever: only GitHub Actions' count.
// A check that has ended in failure makes the verdict red whatever else still runs or waits (#6271): the cook is told now, not after a timeout.
const RED = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"]);
export function checksOf(rollup: { state: string; contexts: { nodes: Context[] } } | null, suites: Suite[] = []): { checks: Checks; failing: string[]; suite?: boolean; redAt?: number } {
  // The last try of a name counts, as in `gh pr checks`: a red check whose rerun is still queued or running is not final.
  const nodes = rollup?.contexts.nodes ?? [];
  const rerun = (one: Context) => nodes.some((other) => other.name === one.name && (other.status !== "COMPLETED" || Date.parse(other.completedAt ?? "") > Date.parse(one.completedAt ?? "")));
  const ended = nodes.filter((one) => one.__typename === "CheckRun" && one.status === "COMPLETED" && RED.has(one.conclusion ?? "") && !rerun(one));
  if (ended.length > 0) return { checks: "failure", failing: ended.map((one) => one.name ?? "?"), ...(Math.max(...ended.map((one) => Date.parse(one.completedAt ?? ""))) > 0 ? { redAt: Math.max(...ended.map((one) => Date.parse(one.completedAt ?? ""))) } : {}) };
  if (suites.some((one) => one.app?.slug === "github-actions" && one.status !== "COMPLETED")) return { checks: "pending", failing: [], suite: true };
  if (rollup === null) return { checks: "none", failing: [] };
  const contexts = nodes.filter((one) => !(one.status === "COMPLETED" && one.name !== undefined && nodes.some((other) => other.name === one.name && other.status === "COMPLETED" && Date.parse(other.completedAt ?? "") > Date.parse(one.completedAt ?? ""))));
  const failing = contexts.filter((one) => FAILED.has(one.conclusion ?? one.state ?? "")).map((one) => one.name ?? one.context ?? "?");
  const pending = contexts.some((one) => (one.__typename === "CheckRun" ? one.status !== "COMPLETED" : one.state === "PENDING" || one.state === "EXPECTED"));
  // A red check is final only when the run is over: a rerun may still be on its way. It is as old as its last check (`redAt`).
  if (pending) return { checks: "pending", failing: [] };
  const redAt = Math.max(...contexts.map((one) => Date.parse(one.completedAt ?? one.createdAt ?? "")));
  return failing.length > 0 ? { checks: "failure", failing, ...(redAt > 0 ? { redAt } : {}) } : { checks: "success", failing: [] };
}
// The pull requests of the kitchen's branches, with the verdict of their checks.
export const deliveriesOf = (raws: RawPr[]): PullRequest[] => raws.flatMap((raw) => {
  const issue = issueOfBranch(raw.headRefName);
  return issue === undefined ? [] : [{ number: raw.number, issue: Number(issue), conflicting: raw.mergeable === "CONFLICTING", branch: raw.headRefName, head: raw.headRefOid, ...checksOf(raw.commits.nodes[0]?.commit.statusCheckRollup ?? null, raw.commits.nodes[0]?.commit.checkSuites?.nodes) }];
});

// What the supervisor sees of the base branch: the last completed run of each workflow, whatever its name and trigger, and its last merge. A read that fails says why.
export async function baseFacts(gh: Gh, repo: string, base: string, mask: (raw: string) => string, local?: LocalFiles): Promise<string> {
  const workflows = await baseWorkflows(gh, repo, base, local);
  const fetched = await gh(["api", `repos/${repo}/actions/runs?branch=${base}&status=completed&per_page=100`]).then((raw) => (JSON.parse(raw) as { workflow_runs: BranchRun[] }).workflow_runs, (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  const own = typeof fetched === "string" || !workflows ? [] : (await Promise.all([...workflows.keys()].filter((id) => id > 0).map((id) => gh(["api", `repos/${repo}/actions/workflows/${id}/runs?branch=${base}&status=completed&per_page=1`]).then((raw) => (JSON.parse(raw) as { workflow_runs?: BranchRun[] }).workflow_runs ?? [], () => [] as BranchRun[])))).flat();
  // A workflow's run on the last commit, if over and newer, is its latest run: the completed list can predate it (it finished between the two reads).
  const head = await readHead(gh, repo, base);
  const onHead = typeof head.runs === "string" ? [] : head.runs.filter((run): run is typeof run & BranchRun => run.status === "completed" && run.event === "push" && run.workflow_id !== undefined && run.conclusion !== null && !!run.id);
  const newest = typeof fetched === "string" ? [] : [...new Map([...fetched, ...own, ...onHead].filter((run) => !workflows || workflowOf(workflows, run)).sort((a, b) => (a.created_at ?? a.updated_at).localeCompare(b.created_at ?? b.updated_at)).map((run) => [run.workflow_id, run])).values()];
  const runs = typeof fetched === "string" ? fetched : newest.map((run) => `${run.name} (${run.event}${run.head_sha ? ` ${run.head_sha.slice(0, 8)}` : ""}) : ${run.conclusion} à ${run.updated_at}`).join("\n") || "aucun run terminé";
  // The kitchen holds the token, the cook and the supervisor do not: it reads the failing jobs and the tail of their logs for them (#5542).
  const reads = await Promise.all(newest.filter((run) => run.id && ["failure", "timed_out", "startup_failure"].includes(run.conclusion)).map((run) => gh(["api", `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`]).then((raw) => {
    const jobs = failingJobs(run.name, (JSON.parse(raw) as { jobs: JobRow[] }).jobs);
    return { jobs, note: jobs.length > 0 ? "" : `- ${run.name} (run ${run.id}): ${run.conclusion}, no job failed or timed out, so there is no job log to read (the run itself did not start or was cancelled)` };
  }, (error: Error) => ({ jobs: [] as Failure[], note: `- ${run.name} (run ${run.id}): ${run.conclusion}, its jobs could not be read: ${error.message.slice(0, 200)}` }))));
  const failing = reads.flatMap((one) => one.jobs);
  const notes = reads.map((one) => one.note).filter(Boolean);
  const failed = failing.length > 0 || notes.length > 0 ? `\nfailing jobs of those runs, with the tail of their logs (put it in a repair-main ticket's body):\n${[failing.length > 0 ? await whatFailed(gh, repo, failing, mask) : "", ...notes].filter(Boolean).join("\n")}` : "";
  return `derniers runs de la branche, un par workflow :\n${runs}\n${await latestCommitRuns(gh, repo, base, workflows, newest, head)}${failed}`;
}

export function githubCodeHost(gh: Gh, repo: string, ticketsAt?: TicketsAt): CodeHost {
  const r = ["-R", repo], links = linksOf("github", repo);
  const api = async <T>(path: string): Promise<T> => JSON.parse(await gh(["api", `repos/${repo}/${path}`])) as T;
  const FAILED_RUN = new Set(["failure", "timed_out", "cancelled", "startup_failure", "action_required"]);
  return {
    baseFacts: (base, mask, local) => baseFacts(gh, repo, base, mask, local),
    pullsText: (branches) => pullsText(gh, repo, branches),
    previousReport: (issue, pr, mask, log) => previousReport({ gh, repo, mask, log }, issue, pr),
    result: (branch, sha) => resultOf(gh, repo, branch, sha), hasRun: (branch, sha) => hasRun(gh, repo, branch, sha), whatFailed: (failures, mask) => whatFailed(gh, repo, failures, mask),
    createBranch: async (name, from) => {
      await gh(["api", "-X", "POST", `repos/${repo}/git/refs`, "-f", `ref=refs/heads/${name}`, "-f", `sha=${(await api<{ object: { sha: string } }>(`git/ref/heads/${from}`)).object.sha}`]).catch((error: Error) => { if (!/already exists/i.test(error.message)) throw error; });
    },
    openPr: async (issue, base, title, report = "", branch = branchOf(issue)) => {
      const text = inert(report.trim());
      // A cook that says its delivery is partial (a line `Part of #N`) does not close its ticket.
      const link = new RegExp(`^Part of #${issue}\\s*$`, "m").test(text) ? "Part of" : "Closes";
      const body = `${link} ${ticketRef(issue, ticketsAt)}${text === "" ? "" : `\n\n${text}`}\n`;
      let edited = false;
      await gh(["pr", "create", ...r, "--head", branch, "--base", base, "--title", `#${issue} — ${title}`, "--body-file", "-"], body).catch(async (error: Error) => {
        if (!/already exists/.test(error.message)) throw error;
        if (text === "") return;
        await gh(["pr", "edit", branch, ...r, "--body-file", "-"], body);
        edited = true;
      });
      if (!edited) return "";
      const now = await gh(["pr", "view", branch, ...r, "--json", "body"]).then((out) => (JSON.parse(out) as { body: string }).body, () => null);
      return now?.includes(text) === true ? "" : "the description of the pull request does not contain the report after `gh pr edit`";
    },
    openEpicPr: (epic, base, title, body) => gh(["pr", "create", ...r, "--head", `epic/${epic}`, "--base", base, "--title", `#${epic} — ${title}`, "--body-file", "-"], inert(epicBody(epic, body, ticketsAt))),
    link: async (pr) => links.delivery(pr),
    issueLink: (issue) => (ticketsAt === undefined ? links.issue(issue) : `${ticketsAt.replace(/\/*$/, "/")}${issue}`), commitLink: links.commit, branchLink: links.branch, imageLink: links.image,
    prBody: async (pr) => (JSON.parse(await gh(["pr", "view", String(pr), ...r, "--json", "body"])) as { body: string }).body,
    setPrBody: async (pr, body) => { await gh(["pr", "edit", String(pr), ...r, "--body-file", "-"], body); },
    merge: (pr, head) => gh(["pr", "merge", String(pr), ...r, "--merge", "--delete-branch", "--match-head-commit", head]), isMerged: async (pr) => (JSON.parse(await gh(["pr", "view", String(pr), ...r, "--json", "state"])) as { state: string }).state === "MERGED",
    closePr: (pr, reason) => gh(["pr", "close", String(pr), ...r, "--delete-branch", "--comment", reason]),
    restartPr: async (pr) => { await gh(["pr", "close", String(pr), ...r]).then(() => gh(["pr", "reopen", String(pr), ...r])); },
    updatePr: async (pr) => { await gh(["api", "-X", "PUT", `repos/${repo}/pulls/${pr}/update-branch`]); },
    prSize: (pr) => api<{ additions: number; deletions: number }>(`pulls/${pr}`),
    mergedPrs: async (base) => (await api<Array<{ number: number; created_at: string; merged_at: string | null; head: { ref: string } }>>(`pulls?state=closed&base=${base}&sort=updated&direction=desc&per_page=100`)).map((pr) => ({ number: pr.number, opened: pr.created_at, merged: pr.merged_at, branch: pr.head.ref })),
    headOf: async (base) => (await api<Array<{ sha?: string }>>(`commits?sha=${base}&per_page=1`))[0]?.sha,
    runs: (commit) => gh(["api", `repos/${repo}/actions/runs?head_sha=${commit}&per_page=50`]).then((out) => (JSON.parse(out) as { workflow_runs: Run[] }).workflow_runs, () => [] as Run[]),
    cancelRun: async (run) => { await gh(["run", "cancel", String(run), ...r]).catch(() => ""); },
    rerunFailed: async (run) => { await gh(["run", "rerun", String(run), "--failed", ...r]); },
    failedJobs: async (commit) => (await api<{ check_runs: Array<{ conclusion: string | null; html_url: string }> }>(`commits/${commit}/check-runs?per_page=100`)).check_runs.filter((one) => FAILED_RUN.has(one.conclusion ?? "")).flatMap((one) => {
      const found = /\/runs\/(\d+)\/job\/(\d+)/.exec(one.html_url);
      return found === null ? [] : [{ run: Number(found[1]), job: Number(found[2]) }];
    }),
    failedLogs: async (pr) => {
      const sha = typeof pr === "string" ? pr : (await api<{ head: { sha: string } }>(`pulls/${pr}`)).head.sha;
      const runs = (await api<{ check_runs: Array<{ name: string; status?: string; conclusion: string | null; html_url: string }> }>(`commits/${sha}/check-runs?per_page=100`)).check_runs;
      if (typeof pr === "string" && (runs.length === 0 || runs.some((check) => check.status !== "completed"))) throw new Error(`the result of ${pr} is missing or unfinished`);
      // `gates` only aggregates the other jobs: it is left out when another job failed, and read as any job when it is the only red one. A job whose log can't be read is explained by its check-run annotations (the failing test and its assertion), unless it was only cancelled by another failure. A cancelled part (`fail-fast`) is no failure: it is not read.
      const red = runs.filter((check) => FAILED.has((check.conclusion ?? "").toUpperCase()) && (check.conclusion ?? "").toUpperCase() !== "CANCELLED");
      const aggregate = red.some((check) => check.name !== "gates") ? "gates" : "";
      const entries = await Promise.all(red.filter((check) => check.name !== aggregate).map(async (check): Promise<{ name: string; steps?: string; log: string } | null> => {
        const job = /\/job\/(\d+)/.exec(check.html_url)?.[1]; if (job === undefined) return { name: check.name, log: `(no Actions log: ${check.html_url})` };
        const listed = await gh(["api", `repos/${repo}/actions/jobs/${job}`]).then((out) => (JSON.parse(out) as { steps?: Array<{ name: string; conclusion: string | null }> }).steps ?? [], () => []);
        const steps = listed.length === 0 ? {} : { steps: listed.map((step) => `${step.name} ${step.conclusion ?? "?"}`).join("; ") };
        // The job's whole log, each line `<job>\t<step>\t<text>`: the text is kept, under a `== <step> ==` line where each step starts.
        const raw = await gh(["run", "view", "--job", job, ...r, "--log"]).catch((error: Error) => error);
        let step: string | undefined;
        if (typeof raw === "string") return { name: check.name, ...steps, log: raw.trimEnd().split("\n").flatMap((line) => {
          const [, name, text] = /^[^\t]*\t([^\t]*)\t([^]*)$/.exec(line) ?? [];
          return name === undefined ? [line] : name === step ? [text as string] : [`== ${(step = name)} ==`, text as string];
        }).join("\n") };
        // A warning explains no failure; a failure's message is given whole.
        const notes = await gh(["api", `repos/${repo}/check-runs/${job}/annotations?per_page=100`]).then((out) => (JSON.parse(out) as Array<{ path?: string; start_line?: number; message?: string; annotation_level?: string }>).filter((note) => note.message && !["warning", "notice"].includes(note.annotation_level ?? "")), () => []);
        const cause = notes.filter((note) => !/was cancell?ed/i.test(note.message ?? "")).map((note) => `${note.path ? `${note.path}${note.start_line ? `:${note.start_line}` : ""}: ` : ""}${note.message ?? ""}`.trimEnd());
        return notes.length > 0 && cause.length === 0 ? null : { name: check.name, ...steps, log: cause.join("\n") || `(log unreadable: ${raw.message})` };
      }));
      return entries.filter((entry) => entry !== null);
    },
  };
}
