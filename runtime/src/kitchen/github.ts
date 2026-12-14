// Everything the kitchen reads from and writes to GitHub, through `gh`.
// The state is read in one paged GraphQL query per turn; the gestures are
// plain `gh` commands. Only text from trusted authors leaves this module; every text it posts has its markers made inert.
import { isClosing } from "../shared/closing.ts";
import { execFile } from "../sans-invite.ts";
import { inert } from "../chef-approval.ts";
import { closeChecked } from "../checked-close.ts";
import { failureLines } from "../failure-lines.ts";
import { failingJobs, type Failure, type JobRow, whatFailed } from "../epic-ci.ts";
import { baseWorkflows, latestCommitRuns, type BranchRun } from "../head-runs.ts";
import type { Checks, Issue, PullRequest } from "./decide.ts";
export type Gh = (args: string[], input?: string) => Promise<string>;
export const ghCli = (bin: string, env: NodeJS.ProcessEnv): Gh => (args, input) =>
  new Promise((resolve, reject) => {
    const child = execFile(bin, args, { env, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => (error ? reject(new Error(`gh ${args.slice(0, 3).join(" ")}: ${stderr.trim() || error.message}`)) : resolve(stdout)));
    // A `gh` that exits before reading its input fails through the callback, never the kitchen (EPIPE).
    child.stdin?.on("error", () => {});
    child.stdin?.end(input ?? "");
  });
import { TRUSTED, trustedIssue } from "../shared/trust.ts";
export { ACCEPTED, TRUSTED } from "../shared/trust.ts";
export const branchOf = (issue: number) => `cook/${issue}-github`;
export const issueOfBranch = (branch: string) => /^cook\/(\d+)-github$/.exec(branch)?.[1] ?? /^epic\/(\d+)$/.exec(branch)?.[1];
import { dependenciesOf, dependsOn } from "../shared/dependencies.ts";
import { capturesOfBody } from "../design/captures.ts";
export { dependsOn };
const QUERY = `query($owner: String!, $name: String!, $cursor: String) {
  viewer { login } repository(owner: $owner, name: $name) {
    issues(states: OPEN, first: 100, after: $cursor, orderBy: {field: CREATED_AT, direction: ASC}) {
      pageInfo { hasNextPage endCursor }
      nodes { number title body author { login __typename } authorAssociation labels(first: 30) { nodes { name } } blockedBy(first: 20) { nodes { number state } } comments(last: 5) { totalCount nodes { body } } }
    }
    refs(refPrefix: "refs/heads/epic/", first: 100) { nodes { name } }
    pullRequests(states: OPEN, first: 100) {
      nodes { number headRefName headRefOid mergeable commits(last: 1) { nodes { commit { checkSuites(first: 20) { nodes { status app { slug } } } statusCheckRollup { state contexts(first: 60) { nodes {
        __typename ... on CheckRun { name conclusion status } ... on StatusContext { context state } } } } } } } }
    }
  }
}`;
type Context = { __typename: string; name?: string; conclusion?: string | null; status?: string; context?: string; state?: string };
type Suite = { status: string; app: { slug: string } | null };
type RawPr = { number: number; headRefName: string; headRefOid?: string; mergeable: string; commits: { nodes: Array<{ commit: { checkSuites?: { nodes: Suite[] }; statusCheckRollup: { state: string; contexts: { nodes: Context[] } } | null } }> } };
type RawIssue = { number: number; title: string; body: string; author?: { login: string; __typename?: string } | null; authorAssociation: string; labels: { nodes: Array<{ name: string }> }; blockedBy?: { nodes: Array<{ number: number; state: string }> }; comments?: { totalCount?: number; nodes: Array<{ body: string }> } };
const FAILED = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "STARTUP_FAILURE", "ACTION_REQUIRED", "ERROR"]);
// A workflow still running is pending even when every check it has created so far is green: jobs that wait on
// another job's output (a planned matrix) appear only later. Other apps' suites
// can stay queued forever, so only GitHub Actions' count.
export function checksOf(rollup: { state: string; contexts: { nodes: Context[] } } | null, suites: Suite[] = []): { checks: Checks; failing: string[]; suite?: boolean } {
  if (suites.some((one) => one.app?.slug === "github-actions" && one.status !== "COMPLETED")) return { checks: "pending", failing: [], suite: true };
  if (rollup === null) return { checks: "none", failing: [] };
  const contexts = rollup.contexts.nodes;
  const failing = contexts.filter((one) => FAILED.has(one.conclusion ?? one.state ?? "")).map((one) => one.name ?? one.context ?? "?");
  const pending = contexts.some((one) => (one.__typename === "CheckRun" ? one.status !== "COMPLETED" : one.state === "PENDING" || one.state === "EXPECTED"));
  // A red check is final only when the run is over: a rerun may still be on its way.
  if (pending) return { checks: "pending", failing: [] };
  return failing.length > 0 ? { checks: "failure", failing } : { checks: "success", failing: [] };
}

export async function readState(gh: Gh, repo: string): Promise<{ issues: Issue[]; prs: PullRequest[]; epicBranches: number[]; viewer?: string }> {
  const [owner, name] = repo.split("/");
  const issues: Issue[] = [];
  let prs: PullRequest[] = [];
  let epicBranches: number[] = [], viewer: string | undefined;
  let cursor: string | null = null;
  do {
    const args = ["api", "graphql", "-f", `query=${QUERY}`, "-F", `owner=${owner}`, "-F", `name=${name}`];
    if (cursor !== null) args.push("-F", `cursor=${cursor}`);
    const { repository: data, viewer: you } = JSON.parse(await gh(args)).data;
    viewer ??= you?.login;
    if (cursor === null) epicBranches = ((data.refs?.nodes ?? []) as Array<{ name: string }>).map((ref) => Number(ref.name)).filter(Number.isInteger);
    for (const raw of data.issues.nodes as RawIssue[]) {
      const labels = raw.labels.nodes.map((label) => label.name);
      // Split: its split comment is among its last five, or its branch `epic/N` exists (a busy epic's comment is older).
      const said = labels.includes("epic") ? (raw.comments?.nodes ?? []).find((one) => /^(?:The kitchen's manager: split|Split by the manager) into /.test(one.body)) : undefined;
      issues.push({ number: raw.number, title: raw.title, labels, author: raw.author?.login, comments: raw.comments?.totalCount, trusted: trustedIssue({ association: raw.authorAssociation, labels, title: raw.title, login: raw.author?.login, bot: raw.author?.__typename === "Bot" }), split: said === undefined && !epicBranches.includes(raw.number) ? undefined : true, children: said === undefined ? undefined : [...said.body.matchAll(/#(\d+)/g)].map((match) => Number(match[1])), closing: isClosing(raw) || undefined, epic: Number(/^Epic: #(\d+)/m.exec(raw.body)?.[1]) || undefined, capturesOf: capturesOfBody(raw.body), dependsOn: dependenciesOf(raw.body, (raw.blockedBy?.nodes ?? []).filter((one) => one.state === "OPEN").map((one) => one.number)) });
    }
    if (cursor === null) prs = (data.pullRequests.nodes as RawPr[]).flatMap((raw) => {
      const issue = issueOfBranch(raw.headRefName);
      if (issue === undefined) return [];
      return [{ number: raw.number, issue: Number(issue), conflicting: raw.mergeable === "CONFLICTING", head: raw.headRefOid, ...checksOf(raw.commits.nodes[0]?.commit.statusCheckRollup ?? null, raw.commits.nodes[0]?.commit.checkSuites?.nodes) }];
    });
    cursor = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null;
  } while (cursor !== null);
  return { issues, prs, epicBranches, viewer };
}

// The ticket as an agent may read it: its title and body, and only the
// comments of trusted authors. Untrusted text never reaches an agent.
export async function ticketText(gh: Gh, repo: string, issue: number): Promise<string> {
  // The REST API, not `gh issue view`: only it says each author's association.
  const raw = JSON.parse(await gh(["api", `repos/${repo}/issues/${issue}`])) as { title: string; body: string | null; author_association: string; user?: { login: string; type: string } | null; labels: Array<{ name: string }> };
  const trusted = trustedIssue({ association: raw.author_association, labels: raw.labels.map((label) => label.name), title: raw.title, login: raw.user?.login, bot: raw.user?.type === "Bot" });
  const comments = (await trustedComments(gh, repo, issue)).map((one) => `--- ${one.author} ---\n${one.body}`);
  return [`# #${issue} ${raw.title}`, trusted ? (raw.body ?? "") : "(body withheld: its author is not trusted)", ...(comments.length > 0 ? ["## Comments", ...comments] : [])].join("\n\n");
}

// The comments of trusted authors on an issue, oldest first.
export async function trustedComments(gh: Gh, repo: string, issue: number): Promise<Array<{ author: string; body: string }>> {
  const pages = JSON.parse(await gh(["api", "--paginate", "--slurp", `repos/${repo}/issues/${issue}/comments?per_page=100`])) as Array<Array<{ user: { login: string } | null; author_association: string; body: string }>>;
  return pages.flat().filter((one) => TRUSTED.has(one.author_association)).map((one) => ({ author: one.user?.login ?? "?", body: one.body }));
}

// What the supervisor sees of the base branch (the last completed run of each workflow, whatever its name and trigger; its last merge) and of each parked ticket (its last comment). A read that fails says why.
export async function mainFacts(gh: Gh, repo: string, base: string, issues: Issue[], mask: (raw: string) => string = (raw) => raw): Promise<{ main: string; parked: string[] }> {
  const read = <T>(path: string, show: (data: T) => string) => gh(["api", `repos/${repo}/${path}`]).then((raw) => show(JSON.parse(raw) as T), (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  const workflows = await baseWorkflows(gh, repo, base);
  const fetched = await gh(["api", `repos/${repo}/actions/runs?branch=${base}&status=completed&per_page=100`]).then((raw) => (JSON.parse(raw) as { workflow_runs: BranchRun[] }).workflow_runs, (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  const own = typeof fetched === "string" || !workflows ? [] : (await Promise.all([...workflows.keys()].map((id) => gh(["api", `repos/${repo}/actions/workflows/${id}/runs?branch=${base}&status=completed&per_page=1`]).then((raw) => (JSON.parse(raw) as { workflow_runs?: BranchRun[] }).workflow_runs ?? [], () => [] as BranchRun[])))).flat();
  const newest = typeof fetched === "string" ? [] : [...new Map([...fetched, ...own].filter((run) => !workflows || workflows.has(run.workflow_id)).sort((a, b) => (a.created_at ?? a.updated_at).localeCompare(b.created_at ?? b.updated_at)).map((run) => [run.workflow_id, run])).values()];
  const runs = typeof fetched === "string" ? fetched : newest.map((run) => `${run.name} (${run.event}${run.head_sha ? ` ${run.head_sha.slice(0, 8)}` : ""}) : ${run.conclusion} à ${run.updated_at}`).join("\n") || "aucun run terminé";
  const parked = issues.filter((one) => one.labels.includes("parked")).map(async (one) => `#${one.number}: ${(await trustedComments(gh, repo, one.number).catch(() => [])).at(-1)?.body.slice(0, 1500) ?? "(no comment)"}`);
  // The kitchen holds the token, the cook and the supervisor do not: it reads the failing jobs and the tail of their logs for them (#5542).
  const reads = await Promise.all(newest.filter((run) => run.id && ["failure", "timed_out", "startup_failure"].includes(run.conclusion)).map((run) => gh(["api", `repos/${repo}/actions/runs/${run.id}/jobs?per_page=100`]).then((raw) => {
    const jobs = failingJobs(run.name, (JSON.parse(raw) as { jobs: JobRow[] }).jobs);
    return { jobs, note: jobs.length > 0 ? "" : `- ${run.name} (run ${run.id}): ${run.conclusion}, no job failed or timed out, so there is no job log to read (the run itself did not start or was cancelled)` };
  }, (error: Error) => ({ jobs: [] as Failure[], note: `- ${run.name} (run ${run.id}): ${run.conclusion}, its jobs could not be read: ${error.message.slice(0, 200)}` }))));
  const failing = reads.flatMap((one) => one.jobs);
  const notes = reads.map((one) => one.note).filter(Boolean);
  const failed = failing.length > 0 || notes.length > 0 ? `\nfailing jobs of those runs, with the tail of their logs (put it in a repair-main ticket's body):\n${[failing.length > 0 ? await whatFailed(gh, repo, failing, mask) : "", ...notes].filter(Boolean).join("\n")}` : "";
  return { main: `derniers runs de la branche, un par workflow :\n${runs}\n${await latestCommitRuns(gh, repo, base, workflows, newest)}${failed}`, parked: await Promise.all(parked) };
}

export function gestures(gh: Gh, repo: string) {
  const r = ["-R", repo];
  return {
    labels: async (issue: number, add: string[], remove: string[] = []) => {
      if (add.length === 0 && remove.length === 0) return;
      const edit = () => gh(["issue", "edit", String(issue), ...r, ...(add.length ? ["--add-label", add.join(",")] : []), ...(remove.length ? ["--remove-label", remove.join(",")] : [])]);
      // A label the repo lacks fails the whole edit: create the ones being added and try once more; a second failure is thrown.
      await edit().catch(async (error) => {
        if (add.length === 0) throw error;
        for (const name of add) await gh(["label", "create", name, ...r, "--force"]).catch(() => "");
        await edit();
      });
    },
    // Closed, read back closed, then commented; a closing that fails says why on the ticket and throws.
    close: (issue: number, body: string, reason = "not planned") => closeChecked(gh, repo, issue, body, reason),
    // A branch from the head of another; one that already exists is left as it is.
    createBranch: async (name: string, from: string) => {
      const sha = (JSON.parse(await gh(["api", `repos/${repo}/git/ref/heads/${from}`])) as { object: { sha: string } }).object.sha;
      await gh(["api", "-X", "POST", `repos/${repo}/git/refs`, "-f", `ref=refs/heads/${name}`, "-f", `sha=${sha}`]).catch((error: Error) => { if (!/already exists/i.test(error.message)) throw error; });
    },
    // Adds lines at the end of the issue's body.
    appendToBody: async (issue: number, lines: string) => {
      const body = (JSON.parse(await gh(["api", `repos/${repo}/issues/${issue}`])) as { body: string | null }).body ?? "";
      await gh(["issue", "edit", String(issue), ...r, "--body-file", "-"], `${body.trimEnd()}\n\n${inert(lines)}\n`);
    },
    // `marker`: the one marker the kitchen puts on its own line, after the text (its request to the chef).
    comment: (issue: number, body: string, marker = "") => gh(["issue", "comment", String(issue), ...r, "--body-file", "-"], `${inert(body)}${marker}`),
    open: async (title: string, body: string, labels: string[] = []): Promise<number> => {
      const url = await gh(["issue", "create", ...r, "--title", inert(title), "--body-file", "-", ...(labels.length ? ["--label", labels.join(",")] : [])], inert(body));
      return Number(url.trim().split("/").pop());
    },
    // The body holds the cook's report under `Closes #N`; a PR already open gets the new delivery's report.
    // Returns what it could not do (the description it left or did not reach), "" when the description holds the report.
    openPr: async (issue: number, base: string, title: string, report = ""): Promise<string> => {
      const text = inert(report.trim());
      // A cook that says its delivery is partial (a line `Part of #N`) does not close its ticket.
      const link = new RegExp(`^Part of #${issue}\\s*$`, "m").test(text) ? "Part of" : "Closes";
      const body = `${link} #${issue}${text === "" ? "" : `\n\n${text}`}\n`;
      let edited = false;
      await gh(["pr", "create", ...r, "--head", branchOf(issue), "--base", base, "--title", `#${issue} — ${title}`, "--body-file", "-"], body).catch(async (error: Error) => {
        if (!/already exists/.test(error.message)) throw error;
        if (text === "") return;
        await gh(["pr", "edit", branchOf(issue), ...r, "--body-file", "-"], body);
        edited = true;
      });
      if (!edited) return "";
      const now = await gh(["pr", "view", branchOf(issue), ...r, "--json", "body"]).then((out) => (JSON.parse(out) as { body: string }).body, () => null);
      return now?.includes(text) === true ? "" : "the description of the pull request does not contain the report after `gh pr edit`";
    },
    // The PR of a finished epic, from its branch to the base.
    openEpicPr: (epic: number, base: string, title: string, body: string) => gh(["pr", "create", ...r, "--head", `epic/${epic}`, "--base", base, "--title", `#${epic} — ${title}`, "--body-file", "-"], inert(body)),
    prBody: async (pr: number): Promise<string> => (JSON.parse(await gh(["pr", "view", String(pr), ...r, "--json", "body"])) as { body: string }).body,
    // The last lines of each failing Actions job's failed steps: the cook has no token to read them. A branch name stands for its head, whose result must be complete.
    failedLogs: async (pr: number | string, max = 5, lines = 40): Promise<Array<{ name: string; log: string }>> => {
      const sha = typeof pr === "string" ? pr : (JSON.parse(await gh(["api", `repos/${repo}/pulls/${pr}`])) as { head: { sha: string } }).head.sha;
      const runs = (JSON.parse(await gh(["api", `repos/${repo}/commits/${sha}/check-runs?per_page=100`])) as { check_runs: Array<{ name: string; status?: string; conclusion: string | null; html_url: string }> }).check_runs;
      if (typeof pr === "string" && (runs.length === 0 || runs.some((check) => check.status !== "completed"))) throw new Error(`the result of ${pr} is missing or unfinished`);
      // `gates` only aggregates the other jobs. A job whose log can't be read is explained by its check-run annotations (the failing test and its assertion), unless it was only cancelled by another failure. A cancelled part (`fail-fast`) is no failure: it is not read.
      const entries = await Promise.all(runs.filter((check) => FAILED.has((check.conclusion ?? "").toUpperCase()) && (check.conclusion ?? "").toUpperCase() !== "CANCELLED" && check.name !== "gates").map(async (check): Promise<{ name: string; log: string } | null> => {
        const job = /\/job\/(\d+)/.exec(check.html_url)?.[1]; if (job === undefined) return { name: check.name, log: `(no Actions log: ${check.html_url})` };
        const raw = await gh(["run", "view", "--job", job, ...r, "--log-failed"]).catch((error: Error) => error);
        if (typeof raw === "string") return { name: check.name, log: failureLines(raw.trimEnd().split("\n").map((line) => line.replace(/^[^\t]*\t[^\t]*\t/, "")), lines) }; // each line is `<job>\t<step>\t<text>`: only the text is kept
        // A warning explains no failure; a failure's message is read whole, as a log: its end holds what ran last.
        const notes = await gh(["api", `repos/${repo}/check-runs/${job}/annotations?per_page=100`]).then((out) => (JSON.parse(out) as Array<{ path?: string; start_line?: number; message?: string; annotation_level?: string }>).filter((note) => note.message && !["warning", "notice"].includes(note.annotation_level ?? "")), () => []);
        const cause = notes.filter((note) => !/was cancell?ed/i.test(note.message ?? "")).flatMap((note) => `${note.path ? `${note.path}${note.start_line ? `:${note.start_line}` : ""}: ` : ""}${note.message ?? ""}`.trimEnd().split("\n"));
        return notes.length > 0 && cause.length === 0 ? null : { name: check.name, log: failureLines(cause, lines) || `(log unreadable: ${raw.message})` };
      }));
      return entries.filter((entry): entry is { name: string; log: string } => entry !== null).slice(0, max);
    },
    // The merge names the head it merges: GitHub refuses it if the branch moved since.
    merge: (pr: number, head: string) => gh(["pr", "merge", String(pr), ...r, "--merge", "--delete-branch", "--match-head-commit", head]),
    ensureLabels: async (names: string[]) => { for (const name of names) await gh(["label", "create", name, ...r, "--force"]).catch(() => ""); },
  };
}
export type Gestures = ReturnType<typeof gestures>;
