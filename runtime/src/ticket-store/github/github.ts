// The ticket store, GitHub's: issues, labels and comments, through `gh`; the turn's state is one paged GraphQL query (it answers the code host's
// open pull requests too). Only text from trusted authors leaves this module; every text it posts has its markers made inert.
import { inert } from "../../chef-approval.ts";
import { deliveriesOf, OPEN_PRS_QUERY, type RawPr } from "../../code-host/github/github.ts";
import { toolsOf } from "../../ticket-tools.ts";
import { zonesOf } from "../../epic-places.ts";
import type { Gh } from "../../code-host/github/gh.ts";
import type { Issue, PullRequest } from "../../kitchen/decide.ts";
import { isClosing } from "../../shared/closing.ts";
import { dependenciesOf } from "../../shared/dependencies.ts";
import { TRUSTED, trustedIssue } from "../../shared/trust.ts";
import type { HostReader } from "../../code-host/reader.ts";
import type { TicketStore } from "../store.ts";

const query = (host: boolean) => `query($owner: String!, $name: String!, $cursor: String) { viewer { login } repository(owner: $owner, name: $name) { issues(states: OPEN, first: 100, after: $cursor, orderBy: {field: CREATED_AT, direction: ASC}) { pageInfo { hasNextPage endCursor } nodes { number title body author { login __typename } authorAssociation labels(first: 30) { nodes { name } } blockedBy(first: 20) { nodes { number state } } comments(last: 5) { totalCount nodes { body createdAt } } } } ${host ? "" : `refs(refPrefix: "refs/heads/epic/", first: 100) { pageInfo { hasNextPage endCursor } nodes { name } } ${OPEN_PRS_QUERY}`} } }`;
type RawIssue = { number: number; title: string; body: string; author?: { login: string; __typename?: string } | null; authorAssociation: string; labels: { nodes: Array<{ name: string }> }; blockedBy?: { nodes: Array<{ number: number; state: string }> }; comments?: { totalCount?: number; nodes: Array<{ body: string; createdAt?: string }> } };

// Every `epic/<n>` branch, not the first hundred: a child of an epic whose branch is not listed is cooked from the base branch (#6361).
type Refs = { pageInfo?: { hasNextPage: boolean; endCursor: string }; nodes?: Array<{ name: string }> } | undefined;
async function epicBranchesOf(gh: Gh, owner: string | undefined, name: string | undefined, first: Refs): Promise<number[]> {
  const found: number[] = [];
  for (let page = first; ; ) {
    found.push(...(page?.nodes ?? []).map((ref) => Number(ref.name)).filter(Number.isInteger));
    if (!page?.pageInfo?.hasNextPage) return found;
    const next = JSON.parse(await gh(["api", "graphql", "-f", "query=query($owner: String!, $name: String!, $cursor: String) { repository(owner: $owner, name: $name) { refs(refPrefix: \"refs/heads/epic/\", first: 100, after: $cursor) { pageInfo { hasNextPage endCursor } nodes { name } } } }", "-F", `owner=${owner}`, "-F", `name=${name}`, "-F", `cursor=${page.pageInfo.endCursor}`])).data.repository.refs as Refs;
    page = next;
  }
}

// `host`: the open deliveries and the epic branches are another code host's to say (GitLab), not this repository's.
export async function readState(gh: Gh, repo: string, host?: HostReader): Promise<{ issues: Issue[]; prs: PullRequest[]; epicBranches: number[]; viewer?: string }> {
  const [owner, name] = repo.split("/");
  const issues: Issue[] = [];
  let prs: PullRequest[] = [], epicBranches: number[] = [], viewer: string | undefined, cursor: string | null = null;
  do {
    const args = ["api", "graphql", "-f", `query=${query(host !== undefined)}`, "-F", `owner=${owner}`, "-F", `name=${name}`];
    if (cursor !== null) args.push("-F", `cursor=${cursor}`);
    const { repository: data, viewer: you } = JSON.parse(await gh(args)).data;
    viewer ??= you?.login;
    if (cursor === null) epicBranches = host !== undefined ? (await host()).epicBranches : await epicBranchesOf(gh, owner, name, data.refs);
    for (const raw of data.issues.nodes as RawIssue[]) {
      const labels = raw.labels.nodes.map((label) => label.name);
      // Split: its split comment is among its last five, or its branch `epic/N` exists (a busy epic's comment is older).
      const said = labels.includes("epic") ? (raw.comments?.nodes ?? []).find((one) => /^(?:The kitchen's manager: split|Split by the manager) into /.test(one.body)) : undefined;
      issues.push({ number: raw.number, title: raw.title, labels, author: raw.author?.login, comments: raw.comments?.totalCount, saidAt: Date.parse(raw.comments?.nodes.at(-1)?.createdAt ?? "") || undefined, trusted: trustedIssue({ association: raw.authorAssociation, labels, title: raw.title, login: raw.author?.login, bot: raw.author?.__typename === "Bot" }), split: said === undefined && !epicBranches.includes(raw.number) ? undefined : true, children: said === undefined ? undefined : [...said.body.matchAll(/#(\d+)/g)].map((match) => Number(match[1])), closing: isClosing(raw) || undefined, epic: Number(/^Epic: #(\d+)/m.exec(raw.body)?.[1]) || undefined, tools: toolsOf(raw.body ?? "").length > 0 ? toolsOf(raw.body ?? "") : undefined, zones: zonesOf(raw.body ?? ""), dependsOn: dependenciesOf(raw.body, (raw.blockedBy?.nodes ?? []).filter((one) => one.state === "OPEN").map((one) => one.number)) });
    }
    if (cursor === null) prs = host !== undefined ? (await host()).prs : deliveriesOf(data.pullRequests.nodes as RawPr[]);
    cursor = data.issues.pageInfo.hasNextPage ? data.issues.pageInfo.endCursor : null;
  } while (cursor !== null);
  return { issues, prs, epicBranches, viewer };
}
export async function ticketText(gh: Gh, repo: string, issue: number): Promise<string> {
  // The REST API, not `gh issue view`: only it says each author's association.
  const raw = JSON.parse(await gh(["api", `repos/${repo}/issues/${issue}`])) as { title: string; body: string | null; author_association: string; user?: { login: string; type: string } | null; labels: Array<{ name: string }> };
  const trusted = trustedIssue({ association: raw.author_association, labels: raw.labels.map((label) => label.name), title: raw.title, login: raw.user?.login, bot: raw.user?.type === "Bot" });
  const comments = (await trustedComments(gh, repo, issue)).map((one) => `--- ${one.author} ---\n${one.body}`);
  return [`# #${issue} ${raw.title}`, trusted ? (raw.body ?? "") : "(body withheld: its author is not trusted)", ...(comments.length > 0 ? ["## Comments", ...comments] : [])].join("\n\n");
}
export async function trustedComments(gh: Gh, repo: string, issue: number): Promise<Array<{ author: string; body: string }>> {
  const pages = JSON.parse(await gh(["api", "--paginate", "--slurp", `repos/${repo}/issues/${issue}/comments?per_page=100`])) as Array<Array<{ user: { login: string } | null; author_association: string; body: string }>>;
  return pages.flat().filter((one) => TRUSTED.has(one.author_association)).map((one) => ({ author: one.user?.login ?? "?", body: one.body }));
}
// The trusted comments of every ticket of the repository posted since `since` (ms), with when each was (#6276).
export async function saidSince(gh: Gh, repo: string, since: number): Promise<Array<{ body: string; at: number }>> {
  const pages = JSON.parse(await gh(["api", "--paginate", "--slurp", `repos/${repo}/issues/comments?since=${new Date(since).toISOString()}&per_page=100`])) as Array<Array<{ author_association: string; body: string; created_at: string }>>;
  return pages.flat().filter((one) => TRUSTED.has(one.author_association)).map((one) => ({ body: one.body, at: Date.parse(one.created_at) }));
}
export function githubTicketStore(gh: Gh, repo: string, host?: HostReader): TicketStore {
  const r = ["-R", repo];
  const api = async <T>(path: string): Promise<T> => JSON.parse(await gh(["api", `repos/${repo}/${path}`])) as T;
  const ensureLabels = async (names: string[]) => { for (const name of names) await gh(["label", "create", name, ...r, "--force"]).catch(() => ""); };
  const create = async (title: string, body: string, labels: string[]) => Number((await gh(["issue", "create", ...r, "--title", title, "--body-file", "-", ...(labels.length ? ["--label", labels.join(",")] : [])], body)).trim().split("/").pop());
  return {
    queue: () => readState(gh, repo, host), text: (ticket) => ticketText(gh, repo, ticket),
    comments: (ticket) => trustedComments(gh, repo, ticket), state: async (ticket) => (await api<{ state?: "open" | "closed" }>(`issues/${ticket}`)).state,
    body: async (ticket) => (await api<{ body: string | null }>(`issues/${ticket}`)).body ?? "",
    latest: async (page) => (await api<Array<{ number: number; title: string; body: string | null; state: "open" | "closed"; created_at: string; author_association: string; labels: Array<{ name: string }>; pull_request?: unknown }>>(`issues?state=all&sort=created&direction=desc&per_page=100${page === undefined ? "" : `&page=${page}`}`))
      .filter((one) => one.pull_request === undefined).map((one) => ({ number: one.number, title: one.title, body: one.body ?? "", open: one.state === "open", created: one.created_at, labels: (one.labels ?? []).map((label) => label.name), trusted: TRUSTED.has(one.author_association) })),
    labels: async (issue, add, remove = []) => {
      if (add.length === 0 && remove.length === 0) return;
      const edit = () => gh(["issue", "edit", String(issue), ...r, ...(add.length ? ["--add-label", add.join(",")] : []), ...(remove.length ? ["--remove-label", remove.join(",")] : [])]);
      await edit().catch(async (error) => {
        if (add.length === 0) throw error;
        await ensureLabels(add);
        await edit();
      });
    },
    ensureLabels,
    // `gh issue close --comment` posted its comment first, so a refused closing left a ticket saying "Closed" while it stayed open: close, read the state back, then say why.
    close: async (issue, text, reason = "not planned") => {
      const state = async () => (await api<{ state?: string }>(`issues/${issue}`)).state;
      const why = await gh(["issue", "close", String(issue), ...r, "--reason", reason]).then(
        () => state().then((now) => (now === "closed" ? "" : "the close command succeeded, but GitHub still shows the ticket open"), (error: Error) => `its state could not be read after closing: ${error.message.slice(0, 500)}`),
        (error: Error) => error.message.slice(0, 500),
      );
      if (why === "") return void (await gh(["issue", "comment", String(issue), ...r, "--body-file", "-"], inert(text)));
      const failure = inert(`The kitchen could not close this ticket: ${why}\n\nThe closing it was for:\n\n${text.split("\n").map((line) => `> ${line}`).join("\n")}`);
      // A retry of the same closing that fails the same way does not say it again.
      const pages = JSON.parse(await gh(["api", "--paginate", "--slurp", `repos/${repo}/issues/${issue}/comments?per_page=100`]).catch(() => "[]")) as Array<Array<{ body: string }>>;
      if (!pages.flat().some((one) => one.body.trim() === failure.trim())) await gh(["issue", "comment", String(issue), ...r, "--body-file", "-"], failure);
      throw new Error(`#${issue} not closed — ${why}`);
    },
    appendToBody: async (issue, lines) => void (await gh(["issue", "edit", String(issue), ...r, "--body-file", "-"], `${((await api<{ body: string | null }>(`issues/${issue}`)).body ?? "").trimEnd()}\n\n${inert(lines)}\n`)),
    comment: (issue, body, marker = "") => gh(["issue", "comment", String(issue), ...r, "--body-file", "-"], `${inert(body)}${marker}`), open: (title, body, labels = []) => create(inert(title), inert(body), labels),
    openMarked: (title, body, labels) => create(title, body, labels),
    labelled: async (label, limit, all = false) => (JSON.parse(await gh(["issue", "list", ...r, "--state", all ? "all" : "open", "--label", label, "--limit", String(limit), "--json", "number,title,state,closedByPullRequestsReferences"])) as Array<{ number: number; title: string; state: string; closedByPullRequestsReferences?: Array<{ number: number }> }>)
      .map((one) => ({ number: one.number, title: one.title, open: one.state === "OPEN", fixes: (one.closedByPullRequestsReferences ?? []).map((pr) => pr.number) })),
    blockers: async (ticket) => (await api<Array<{ number: number }>>(`issues/${ticket}/dependencies/blocked_by?per_page=100`)).map((one) => one.number),
    block: async (ticket, blocker) => { await gh(["api", "-X", "POST", `repos/${repo}/issues/${ticket}/dependencies/blocked_by`, "-F", `issue_id=${(await api<{ id: number }>(`issues/${blocker}`)).id}`]); },
    writeNote: async (ticket, body, note) => (JSON.parse(note === undefined
      ? await gh(["api", "-X", "POST", `repos/${repo}/issues/${ticket}/comments`, "-F", "body=@-"], body)
      : await gh(["api", "-X", "PATCH", `repos/${repo}/issues/comments/${note}`, "-F", "body=@-"], body).catch((error: Error) => { throw Object.assign(error, { gone: /\b404\b|Not Found/.test(error.message) }); })) as { id: number }).id,
    childrenOf: async (epic) => (JSON.parse(await gh(["issue", "list", ...r, "--state", "all", "--limit", "100", "--search", `"Epic: #${epic}" in:body`, "--json", "number,title,body,stateReason"])) as Array<{ number: number; title: string; body: string; stateReason?: string }>)
      .map((one) => ({ number: one.number, title: one.title, body: one.body, dropped: one.stateReason === "NOT_PLANNED" })),
  };
}

// The open deliveries and the epic branches alone: what a ticket store elsewhere needs of a GitHub code host to build its queue.
export async function readHost(gh: Gh, repo: string): Promise<{ prs: PullRequest[]; epicBranches: number[] }> {
  const [owner, name] = repo.split("/");
  const { repository } = JSON.parse(await gh(["api", "graphql", "-f", `query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { refs(refPrefix: "refs/heads/epic/", first: 100) { pageInfo { hasNextPage endCursor } nodes { name } } ${OPEN_PRS_QUERY} } }`, "-F", `owner=${owner}`, "-F", `name=${name}`])).data;
  return { prs: deliveriesOf(repository.pullRequests.nodes as RawPr[]), epicBranches: await epicBranchesOf(gh, owner, name, repository.refs) };
}
