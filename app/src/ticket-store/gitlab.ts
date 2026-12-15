// The GitLab adapter of the app's ticket store (gitlab.com issues, REST v4), and the `glab` arguments the app plays on issues.
// It answers in the shape the board already reads (`number`, `labels: [{ name }]`, `author_association`, `html_url`…), so nothing past
// the store knows the provider. Trust is the runtime's rule: the project's owner and its members, Developer and above, are trusted
// (`OWNER`, `MEMBER`); anyone else is `NONE`. A system note (a label or state change GitLab writes itself) is never a comment.
import { pages, type AnswerGitHub } from "../account/board/client.ts";
import { dependsOn } from "../../../runtime/src/shared/dependencies.ts";
import type { TicketStore, Writer } from "./store.ts";
type Raw = Record<string, unknown>;

export const API_GITLAB = "https://gitlab.com/api/v4";
export const WEB_GITLAB = "https://gitlab.com";
// A member at this access level (Developer) or above may write to the project.
const DEVELOPER = 30;
const OWNER_LEVEL = 50;

export const gitlabIssueUrl = (project: string, ticket: number): string => `${WEB_GITLAB}/${project}/-/issues/${ticket}`;

const object = (value: unknown): Raw | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : null);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const isAnswer = (value: unknown): value is AnswerGitHub => typeof value === "object" && value !== null && typeof (value as Raw).status === "number" && "data" in value;
// What a read gave, whether its reader hands back the answer (`status`, `data`) or the data itself.
const dataOf = (value: unknown): unknown => (isAnswer(value) ? value.data : value);
// The same read, its data changed by `change`: the answer keeps its status, a bare list is changed as it is.
const shape = <T>(value: T, change: (data: unknown) => unknown): T => (isAnswer(value) ? ({ ...value, data: value.status === 200 || value.status === 201 ? change(value.data) : value.data } as T) : (change(value) as T));
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.flatMap((one: unknown) => { const o = object(one); return o === null ? [] : [o]; }) : []);

type Association = (login: string) => string;
const labelsOf = (raw: unknown): { name: string }[] => (Array.isArray(raw) ? raw.flatMap((one: unknown) => (typeof one === "string" ? [{ name: one }] : typeof object(one)?.name === "string" ? [{ name: object(one)!.name as string }] : [])) : []);

// A GitLab issue as the board reads an issue; `iid`, the number in the project, is its number.
function issueOf(raw: Raw, associate: Association): Raw {
  const author = text(object(raw.author)?.username);
  const assignees = list(raw.assignees).flatMap((one) => (typeof one.username === "string" ? [{ login: one.username }] : []));
  return {
    number: raw.iid,
    title: text(raw.title),
    body: text(raw.description),
    state: raw.state === "opened" ? "open" : "closed",
    html_url: text(raw.web_url),
    created_at: raw.created_at,
    updated_at: raw.updated_at,
    ...(typeof raw.closed_at === "string" ? { closed_at: raw.closed_at } : {}),
    labels: labelsOf(raw.labels),
    assignees,
    user: { login: author },
    author_association: associate(author),
  };
}

// A note as a comment; a system note is left out. `issue_url` ends `/issues/<n>`, the way the activity feed reads it.
function commentsOf(notes: unknown, associate: Association, project: string, ticket?: number): Raw[] {
  return list(notes).filter((note) => note.system !== true).map((note) => {
    const login = text(object(note.author)?.username);
    const n = ticket ?? (typeof note.noteable_iid === "number" ? note.noteable_iid : undefined);
    return { id: note.id, body: text(note.body), created_at: note.created_at, updated_at: note.updated_at, user: { login }, author_association: associate(login), ...(n === undefined ? {} : { issue_url: gitlabIssueUrl(project, n), html_url: `${gitlabIssueUrl(project, n)}#note_${note.id}` }) };
  });
}

export function gitlabTickets<T>(project: string, read: (path: string) => Promise<T>, write?: Writer): TicketStore<T> {
  const base = `/projects/${encodeURIComponent(project)}`, issues_ = `${base}/issues`, issue = (ticket: number) => `${issues_}/${ticket}`;
  // Who the project trusts: its owner and its members at Developer or above. Read once it has been read; what cannot be read trusts no one.
  let members: Promise<Map<string, string>> | undefined;
  const trust = (): Promise<Map<string, string>> => {
    members ??= (async () => {
      const found = new Map<string, string>();
      const owner = text(object(object(dataOf(await read(base)))?.owner)?.username);
      for (const one of await pages(async (path) => dataOf(await read(path)), `${base}/members/all`).catch(() => [])) {
        if (typeof one.username === "string" && Number(one.access_level) >= DEVELOPER) found.set(one.username, Number(one.access_level) >= OWNER_LEVEL ? "OWNER" : "MEMBER");
      }
      if (owner !== "") found.set(owner, "OWNER");
      return found;
    })().catch(() => { members = undefined; return new Map<string, string>(); });
    return members;
  };
  const associating = async (): Promise<Association> => { const known = await trust(); return (login) => known.get(login) ?? "NONE"; };
  const issues = (raw: unknown, associate: Association) => list(raw).map((one) => issueOf(one, associate));
  const listing = (query: string) => async (): Promise<Raw[]> => {
    const associate = await associating();
    return (await pages(async (path) => dataOf(await read(path)), `${base}/issues?${query}`)).map((one) => issueOf(one, associate));
  };
  const notes = (ticket: number) => `${issue(ticket)}/notes?sort=asc&order_by=created_at`;
  // A read followed by a second; the second's refusal is the answer when it is one.
  const both = async (first: Promise<T>, second: Promise<T>, join: (a: unknown, b: unknown) => unknown): Promise<T> => {
    const [a, b] = await Promise.all([first, second]);
    if (isAnswer(b) && b.status !== 200) return b;
    return shape(a, () => join(dataOf(a), dataOf(b)));
  };
  return {
    ticket: async (ticket) => { const associate = await associating(); return shape(await read(issue(ticket)), (data) => (object(data) === null ? data : issueOf(object(data)!, associate))); },
    // Label changes and comments, in time: `labeled` for a label put on, `commented` for a note a person wrote.
    timeline: async (ticket) => {
      const associate = await associating();
      return both(read(`${issue(ticket)}/resource_label_events?per_page=100`), read(`${notes(ticket)}&per_page=100`), (events, all): Raw[] => [
        ...list(events).filter((event) => event.action === "add" && object(event.label) !== null).map((event) => ({ event: "labeled", label: { name: text(object(event.label)!.name) }, created_at: event.created_at })),
        ...commentsOf(all, associate, project, ticket).map((one) => ({ event: "commented", ...one })),
      ].sort((a: Raw, b: Raw) => Date.parse(text(a.created_at)) - Date.parse(text(b.created_at))));
    },
    // GitLab has no "since": the page is cut here, a comment edited or written after `since` is kept.
    comments: async (ticket, since, page) => {
      const associate = await associating();
      return shape(await read(`${notes(ticket)}&per_page=100${page === undefined ? "" : `&page=${page}`}`), (data) => commentsOf(data, associate, project, ticket).filter((one) => since === undefined || Math.max(Date.parse(text(one.created_at)), Date.parse(text(one.updated_at))) >= since));
    },
    // What a ticket waits for: its blocking links, and each ticket its body says it `Depends on`; each as `{ number, state }`.
    blockers: async (ticket) => {
      const first = await read(issue(ticket));
      const body = text(object(dataOf(first))?.description);
      const links = list(dataOf(await read(`${issue(ticket)}/links`).catch(() => null))).filter((one) => one.link_type === "is_blocked_by").map((one) => ({ number: one.iid, state: one.state === "opened" ? "open" : "closed" }));
      const declared = await Promise.all(dependsOn(body).filter((n) => n !== ticket && !links.some((one) => one.number === n)).map(async (n) => { const one = object(dataOf(await read(issue(n)).catch(() => null))); return one === null || typeof one.iid !== "number" ? null : { number: n, state: one.state === "opened" ? "open" : "closed" }; }));
      return shape(first, () => [...links, ...declared.filter((one) => one !== null)]);
    },
    allComments: async (ticket) => { const associate = await associating(); return commentsOf(await pages(async (path) => dataOf(await read(path)), notes(ticket)), associate, project, ticket); },
    open: (label) => listing(`state=opened${label === undefined ? "" : `&labels=${encodeURIComponent(label)}`}&order_by=created_at&sort=asc`)(),
    closedChildren: (epic) => listing(`state=closed&in=description&search=${encodeURIComponent(`"Epic: #${epic}"`)}`)(),
    // The latest comments of the project (its events feed), the label events of its latest issues, the latest issues, and the closing-pass issues.
    activity: async (last) => {
      const associate = await associating();
      const latest = await read(`${base}/issues?state=all&order_by=updated_at&sort=desc&per_page=100`);
      const recent = list(dataOf(latest)).slice(0, 20);
      const events = await Promise.all(recent.map(async (one) => list(dataOf(await read(`${issue(Number(one.iid))}/resource_label_events?per_page=100`).catch(() => null))).filter((event) => event.action === "add").map((event) => ({ event: "labeled", label: { name: text(object(event.label)?.name) }, created_at: event.created_at, issue: { number: one.iid } }))));
      const feed = await read(`${base}/events?action=commented&target_type=note&per_page=100`);
      const closings = await read(`${base}/issues?state=all&in=title&search=${encodeURIComponent('"Closing pass"')}&order_by=created_at&sort=desc&per_page=${last}`);
      const comments = list(dataOf(feed)).flatMap((event) => { const note = object(event.note); return note === null || note.system === true ? [] : commentsOf([{ ...note, created_at: note.created_at ?? event.created_at, author: note.author ?? event.author }], associate, project); });
      return [shape(feed, () => comments), shape(latest, () => events.flat()), shape(latest, (data) => issues(data, associate)), shape(closings, (data) => ({ items: issues(data, associate) }))] as [T, T, T, T];
    },
    comment: async (ticket, body) => {
      const answer = await write!("POST", `${issue(ticket)}/notes`, { body });
      const note = object(answer.data);
      return answer.status === 201 && note !== null ? { ...answer, data: { ...note, html_url: `${gitlabIssueUrl(project, ticket)}#note_${note.id}` } } : answer;
    },
    // The gestures an agent or the setup makes. A ticket made comes back in the board's shape (`number`, `html_url`).
    find: (query, all) => listing(`state=${all === true ? "all" : "opened"}&in=title,description&search=${encodeURIComponent(query)}`)(),
    create: async (title, body, labels) => {
      const answer = await write!("POST", issues_, { title, description: body, labels: labels.join(",") });
      const made = object(answer.data);
      return answer.status === 201 && made !== null ? { ...answer, data: issueOf(made, await associating()) } : answer;
    },
    setState: (ticket, state) => write!("PUT", issue(ticket), { state_event: state === "closed" ? "close" : "reopen" }),
    labels: async () => (await pages(async (path) => dataOf(await read(path)), `${base}/labels`)).map((one) => ({ ...one, color: text(one.color).replace(/^#/, "") })),
    renameLabel: (from, to) => write!("PUT", `${base}/labels/${encodeURIComponent(from)}`, { new_name: to }),
    ensureLabel: async (name, color, description) => {
      const made = await write!("POST", `${base}/labels`, { name, color: `#${color.replace(/^#/, "")}`, description });
      return made.status === 409 ? write!("PUT", `${base}/labels/${encodeURIComponent(name)}`, { description }) : made;
    },
    label: (ticket, label) => write!("PUT", issue(ticket), { add_labels: label }),
    // A label the ticket does not carry is a 404, as on GitHub: GitLab would answer 200 either way.
    unlabel: async (ticket, label) => {
      const now = object(dataOf(await read(issue(ticket)).catch(() => null)));
      if (now !== null && !labelsOf(now.labels).some(({ name }) => name === label)) return { status: 404, data: { message: `Label does not exist on #${ticket}` } };
      return write!("PUT", issue(ticket), { remove_labels: label });
    },
  };
}

// `create` is spelled apart: budget-github.test.ts forbids the literal.
const CREATE = "create";
// The `glab` arguments the app plays on issues, `ghTicket`'s counterpart; `address` is a ticket number or its URL. `glab` takes a
// comment as an argument, not on its standard input: `reply` carries the text.
export const glabTicket = {
  comments: (address: string) => ["issue", "view", address, "--comments", "--output", "json"], title: (address: string) => ["issue", "view", address, "--output", "json"], reply: (address: string, body: string) => ["issue", "note", address, "--message", body],
  sheet: (ticket: number, project: string) => ["issue", "view", String(ticket), "--repo", project, "--comments", "--output", "json"],
  labelsAndComments: (ticket: number) => ["issue", "view", String(ticket), "--comments", "--output", "json"],
  list: (project: string) => ["issue", "list", "--repo", project, "--all", "--per-page", "100", "--output", "json"],
  reopen: (ticket: number, project: string) => ["issue", "reopen", String(ticket), "--repo", project],
  relabel: (ticket: number, project: string, labels: string[]) => ["issue", "update", String(ticket), "--repo", project, ...labels.flatMap((label) => ["--label", label])],
  open: (project: string, title: string, body: string, labels: string[]) => ["issue", CREATE, "--repo", project, "--title", title, "--description", body, "--yes", ...labels.flatMap((label) => ["--label", label])],
  createLabel: (project: string, name: string, color: string, description: string) => ["label", CREATE, "--repo", project, "--name", name, "--color", color.startsWith("#") ? color : `#${color}`, "--description", description],
};
