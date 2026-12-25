// The ticket store, GitLab's: issues of a project on gitlab.com, through the transport (`../../code-host/gitlab/api.ts`), a ticket being its project-scoped number (`iid`).
// Trusted: the project's owner or a member at Developer (30) and above, inherited group members included. Only their text leaves this module; every text posted has its markers made inert.
// What the free tier lacks is replaced: no "blocked by" links (the `Depends on #N` lines are read and written), no closing reason (the `not-planned` label says it).
import { inert } from "../../chef-approval.ts";
import type { Gl } from "../../code-host/gitlab/api.ts";
import type { HostReader } from "../../code-host/reader.ts";
import type { Issue } from "../../kitchen/decide.ts";
import { isClosing } from "../../shared/closing.ts";
import { dependsOn } from "../../shared/dependencies.ts";
import { toolsOf } from "../../ticket-tools.ts";
import { zonesOf } from "../../epic-places.ts";
import { ACCEPTED, trustedIssue } from "../../shared/trust.ts";
import type { TicketStore } from "../store.ts";

export const DEVELOPER = 30, NOT_PLANNED = "not-planned";
type Raw = { iid: number; title: string; description: string | null; state: string; created_at: string; labels: string[]; author?: { id: number; username: string; bot?: boolean } | null; user_notes_count?: number; updated_at?: string };
type Note = { id: number; body: string; system: boolean; author?: { id: number; username: string } | null };
// The epic branches and the open deliveries are the code host's to say (it may be GitHub or GitLab): `../code-host/reader.ts`.
const SPLIT = /^(?:The kitchen's manager: split|Split by the manager) into /;

export function gitlabTicketStore(gl: Gl, repo: string, host: HostReader = async () => ({ prs: [], epicBranches: [] })): TicketStore {
  const at = (rest: string) => gl.project(repo, rest);
  const issue = (n: number, rest = "") => at(`/issues/${n}${rest}`);
  const read = async (n: number) => (await gl.call({ path: issue(n) })) as Raw;
  const writers = async () => new Set(((await gl.pages({ path: at("/members/all") })) as Array<{ id: number; access_level: number }>).filter((one) => one.access_level >= DEVELOPER).map((one) => one.id));
  // `accepted` counts only when the last event on that label is an add by a writer: a Reporter labelling their own issue does not make it trusted.
  const acceptedByWriter = async (raw: Raw, members: Set<number>) => {
    if (!raw.labels.includes(ACCEPTED)) return false;
    const events = (await gl.pages({ path: issue(raw.iid, "/resource_label_events") })) as Array<{ action: string; label?: { name: string } | null; user?: { id: number } | null }>;
    const last = events.filter((one) => one.label?.name === ACCEPTED).at(-1);
    return last?.action === "add" && last.user !== null && last.user !== undefined && members.has(last.user.id);
  };
  const trustOf = async (raw: Raw, members: Set<number>) => {
    const labels = raw.labels.filter((one) => one !== ACCEPTED), member = raw.author !== null && raw.author !== undefined && members.has(raw.author.id);
    return trustedIssue({ association: member ? "MEMBER" : "NONE", labels: !member && await acceptedByWriter(raw, members) ? raw.labels : labels, title: raw.title, login: raw.author?.username, bot: false });
  };
  const notes = async (n: number) => ((await gl.pages({ path: issue(n, "/notes"), query: { sort: "asc", order_by: "created_at" } })) as Note[]).filter((one) => !one.system);
  const trustedComments = async (n: number) => {
    const members = await writers();
    return (await notes(n)).filter((one) => one.author && members.has(one.author.id)).map((one) => ({ author: one.author?.username ?? "?", body: one.body }));
  };
  const edit = (n: number, body: Record<string, unknown>) => gl.call({ method: "PUT", path: issue(n), body });
  const postNote = async (n: number, body: string) => ((await gl.call({ method: "POST", path: issue(n, "/notes"), body: { body } })) as { id: number }).id;
  const create = async (title: string, body: string, labels: string[]) => ((await gl.call({ method: "POST", path: at("/issues"), body: { title, description: body, labels: labels.join(",") } })) as { iid: number }).iid;
  const ensureLabels = async (names: string[]) => { for (const name of names) await gl.call({ method: "POST", path: at("/labels"), body: { name, color: "#808080" } }).catch(() => null); };
  const appendToBody = async (n: number, lines: string) => void (await edit(n, { description: `${((await read(n)).description ?? "").trimEnd()}\n\n${inert(lines)}\n` }));
  const listed = async (query: Record<string, string>) => (await gl.pages({ path: at("/issues"), query })) as Raw[];
  return {
    queue: async () => {
      const members = await writers(), { prs, epicBranches } = await host();
      const issues: Issue[] = [];
      for (const raw of await listed({ state: "opened", order_by: "created_at", sort: "asc" })) {
        const body = raw.description ?? "";
        // Split: its split comment is among its notes, or its branch `epic/N` exists.
        const said = raw.labels.includes("epic") ? (await notes(raw.iid).catch(() => [])).find((one) => SPLIT.test(one.body)) : undefined;
        issues.push({ number: raw.iid, title: raw.title, labels: raw.labels, author: raw.author?.username, comments: raw.user_notes_count, saidAt: Date.parse(raw.updated_at ?? "") || undefined, trusted: await trustOf(raw, members), split: said === undefined && !epicBranches.includes(raw.iid) ? undefined : true, children: said === undefined ? undefined : [...said.body.matchAll(/#(\d+)/g)].map((match) => Number(match[1])), closing: isClosing({ title: raw.title, body }) || undefined, epic: Number(/^Epic: #(\d+)/m.exec(body)?.[1]) || undefined, tools: toolsOf(body).length > 0 ? toolsOf(body) : undefined, zones: zonesOf(body), dependsOn: dependsOn(body) });
      }
      return { issues, prs, epicBranches, viewer: (await gl.user()).username };
    },
    text: async (n) => {
      const raw = await read(n), trusted = await trustOf(raw, await writers()), comments = (await trustedComments(n)).map((one) => `--- ${one.author} ---\n${one.body}`);
      return [`# #${n} ${raw.title}`, trusted ? (raw.description ?? "") : "(body withheld: its author is not trusted)", ...(comments.length > 0 ? ["## Comments", ...comments] : [])].join("\n\n");
    },
    comments: trustedComments,
    state: async (n) => ((await read(n)).state === "closed" ? "closed" : "open"),
    body: async (n) => (await read(n)).description ?? "",
    latest: async (page) => {
      const members = await writers();
      return ((await gl.call({ path: at("/issues"), query: { order_by: "created_at", sort: "desc", per_page: 100, ...(page === undefined ? {} : { page }) } })) as Raw[])
        .map((one) => ({ number: one.iid, title: one.title, body: one.description ?? "", open: one.state === "opened", created: one.created_at, labels: one.labels, trusted: one.author !== null && one.author !== undefined && members.has(one.author.id) }));
    },
    labels: async (n, add, remove = []) => {
      if (add.length === 0 && remove.length === 0) return;
      const put = () => edit(n, { ...(add.length ? { add_labels: add.join(",") } : {}), ...(remove.length ? { remove_labels: remove.join(",") } : {}) });
      await put().catch(async (error) => { if (add.length === 0) throw error; await ensureLabels(add); await put(); });
    },
    ensureLabels,
    // Closed, read back, then said: a refused closing says why on the ticket and throws. `not planned` is the label `not-planned`: GitLab has no closing reason.
    close: async (n, text, reason = "not planned") => {
      const why = await edit(n, { state_event: "close", ...(reason === "not planned" ? { add_labels: NOT_PLANNED } : {}) }).then(
        () => read(n).then((now) => (now.state === "closed" ? "" : "the close succeeded, but GitLab still shows the ticket open"), (error: Error) => `its state could not be read after closing: ${error.message.slice(0, 500)}`),
        (error: Error) => error.message.slice(0, 500),
      );
      if (why === "") return void (await postNote(n, inert(text)));
      const failure = inert(`The kitchen could not close this ticket: ${why}\n\nThe closing it was for:\n\n${text.split("\n").map((line) => `> ${line}`).join("\n")}`);
      // A retry of the same closing that fails the same way does not say it again.
      if (!(await notes(n).catch(() => [])).some((one) => one.body.trim() === failure.trim())) await postNote(n, failure);
      throw new Error(`#${n} not closed — ${why}`);
    },
    comment: async (n, body, marker = "") => String(await postNote(n, `${inert(body)}${marker}`)),
    appendToBody,
    open: (title, body, labels = []) => create(inert(title), inert(body), labels), openMarked: create,
    labelled: async (label, limit, all = false) => (await listed({ labels: label, state: all ? "all" : "opened" })).slice(0, limit).map((one) => ({ number: one.iid, title: one.title, open: one.state === "opened" })),
    blockers: async (n) => dependsOn((await read(n)).description ?? ""),
    block: async (n, blocker) => { if (!dependsOn((await read(n)).description ?? "").includes(blocker)) await appendToBody(n, `Depends on #${blocker}`); },
    writeNote: async (n, body, note) => note === undefined ? postNote(n, body)
      : ((await gl.call({ method: "PUT", path: issue(n, `/notes/${note}`), body: { body } }).catch((error: Error) => { throw Object.assign(error, { gone: /\b404\b|Not Found/.test(error.message) }); })) as { id: number }).id,
    childrenOf: async (epic) => (await listed({ state: "all", search: `Epic: #${epic}`, in: "description" })).filter((one) => new RegExp(`^Epic: #${epic}\\b`, "m").test(one.description ?? ""))
      .map((one) => ({ number: one.iid, title: one.title, body: one.description ?? "", dropped: one.labels.includes(NOT_PLANNED) })),
  };
}
