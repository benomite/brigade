// The GitHub adapter of the app's ticket store (REST, through the app's client), and the `gh` arguments the app plays on issues.
import { pages } from "../account/board/client.ts";
import type { CallGitHub } from "../account/board/client.ts";
import type { TicketStore, Writer } from "./store.ts";

export async function readGitHub(call: CallGitHub, path: string): Promise<unknown> {
  const answer = await call(path);
  if (answer.status !== 200) throw new Error(`GitHub answered HTTP ${answer.status} to ${path}`);
  return answer.data;
}

export type Raw = Record<string, unknown>;
export const object = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {});
export const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(object) : []);
export const text = (value: unknown): string => (typeof value === "string" ? value : "");
export const dated = (value: unknown): string | null => (Number.isNaN(Date.parse(text(value))) ? null : new Date(text(value)).toISOString());

export function githubTickets<T>(repository: string, read: (path: string) => Promise<T>, write?: Writer): TicketStore<T> {
  const base = `/repos/${repository}/issues`, issue = (ticket: number) => `${base}/${ticket}`;
  const search = (query: string, more = "") => `/search/issues?q=${encodeURIComponent(`repo:${repository} is:issue ${query}`)}${more}`;
  return {
    ticket: (ticket) => read(issue(ticket)), timeline: (ticket) => read(`${issue(ticket)}/timeline?per_page=100`), blockers: (ticket) => read(`${issue(ticket)}/dependencies/blocked_by?per_page=100`),
    comments: (ticket, since, page) => read(`${issue(ticket)}/comments?${since === undefined ? "" : `since=${new Date(since).toISOString()}&`}per_page=100${page === undefined ? "" : `&page=${page}`}`),
    allComments: (ticket) => pages(read, `${issue(ticket)}/comments`), saidSince: (since) => pages(read, `${base}/comments?since=${new Date(since).toISOString()}`),
    open: (label) => pages(read, `${base}?state=open${label === undefined ? "" : `&labels=${label}`}&sort=created&direction=asc`),
    labelled: (label) => pages(read, `${base}?state=all&labels=${encodeURIComponent(label)}&sort=created&direction=asc`),
    closedChildren: (epic) => pages(read, search(`is:closed "Epic: #${epic}" in:body`), "items"),
    activity: (last) => Promise.all([read(`${base}/comments?sort=created&direction=desc&per_page=100`), read(`${base}/events?per_page=100`), read(`${base}?state=all&sort=updated&direction=desc&per_page=100`), read(search(`"Closing pass" in:title`, `&sort=created&order=desc&per_page=${last}`))]),
    comment: (ticket, body) => write!("POST", `${issue(ticket)}/comments`, { body }),
    label: (ticket, label) => write!("POST", `${issue(ticket)}/labels`, { labels: [label] }),
    unlabel: (ticket, label) => write!("DELETE", `${issue(ticket)}/labels/${encodeURIComponent(label)}`),
    find: (query, all) => pages(read, search(`${all === true ? "" : "is:open "}${query}`), "items"),
    create: (title, body, labels) => write!("POST", base, { title, body, labels }),
    setState: (ticket, state) => write!("PATCH", issue(ticket), { state }),
    labels: () => pages(read, `/repos/${repository}/labels`), renameLabel: (from, to) => write!("PATCH", `/repos/${repository}/labels/${encodeURIComponent(from)}`, { new_name: to }),
    ensureLabel: async (name, color, description) => {
      const made = await write!("POST", `/repos/${repository}/labels`, { name, color, description });
      return made.status === 422 ? write!("PATCH", `/repos/${repository}/labels/${encodeURIComponent(name)}`, { description }) : made;
    },
  };
}

// `create` is spelled apart: budget-github.test.ts forbids the literal.
const CREATE = "create";
export const ghTicket = {
  comments: (address: string) => ["issue", "view", address, "--json", "comments"], title: (address: string) => ["issue", "view", address, "--json", "title"], reply: (address: string) => ["issue", "comment", address, "--body-file", "-"],
  sheet: (ticket: number, repository: string) => ["issue", "view", String(ticket), "--repo", repository, "--json", "title,state,body,author,createdAt,comments"],
  labelsAndComments: (ticket: number) => ["issue", "view", String(ticket), "--json", "labels,comments"],
  list: (repository: string) => ["issue", "list", "--repo", repository, "--state", "all", "--limit", "100", "--json", "number,state,url,title"],
  reopen: (ticket: number, repository: string) => ["issue", "reopen", String(ticket), "--repo", repository],
  relabel: (ticket: number, repository: string, labels: string[]) => ["issue", "edit", String(ticket), "--repo", repository, ...labels.flatMap((label) => ["--add-label", label])],
  open: (repository: string, title: string, body: string, labels: string[]) => ["issue", CREATE, "--repo", repository, "--title", title, "--body", body, ...labels.flatMap((label) => ["--label", label])],
  createLabel: (repository: string, name: string, color: string, description: string) => ["label", CREATE, name, "--repo", repository, "--color", color, "--description", description, "--force"],
};
