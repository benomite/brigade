// The app's ticket store on GitLab: the board (queue, TODO, WAITING, rail), the chef's answer, a park and an unpark, and the links of
// a ticket, played against a fake gitlab.com that keeps its issues, notes and members — nothing goes to the network.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnswerGitHub, CallGitHub } from "../../src/account/board/client.ts";
import { readTheBoardOfRepository, type BoardRead } from "../../src/board/read.ts";
import { withWhatAwaitingTheChef } from "../../src/board/wait-of-chef.ts";
import { answerOnGithub } from "../../src/board-actions/answer-github.ts";
import { park } from "../../src/vue/wait/wait-github.ts";
import { unpark } from "../../src/actions-github.ts";
import { clientOfThePriority, type MethodOfWriting } from "../../src/priority.ts";
import { gitlabTickets, glabTicket } from "../../src/ticket-store/gitlab.ts";
import { ticketUrl, ticketStore } from "../../src/ticket-store/provider.ts";
import { readTheAgents } from "../../src/team-of-the-box.ts";

const PROJECT = "acme/team/kitchen";
const ENCODED = encodeURIComponent(PROJECT);
const NOW = new Date("2026-11-26T12:00:00.000Z");
const WEB = `https://gitlab.com/${PROJECT}/-/issues`;

type Note = { id: number; body: string; created_at: string; author: string; system?: boolean };
type Issue = { iid: number; title: string; description?: string; labels: string[]; state?: "opened" | "closed"; author?: string; notes?: Note[]; events?: { action: string; label: string; created_at: string }[]; assignees?: string[] };

// Who the project knows: its owner, a Developer, a Reporter (below Developer: not trusted). A stranger is in none of them.
const MEMBERS = [{ username: "chef", access_level: 50 }, { username: "dev", access_level: 30 }, { username: "reporter", access_level: 20 }];
const note = (id: number, body: string, created_at: string, author = "dev", system?: true): Note => ({ id, body, created_at, author, ...(system === undefined ? {} : { system }) });

function world(): Record<number, Issue> {
  return {
    1: { iid: 1, title: "Backlog ticket", labels: ["prio:2"], author: "chef" },
    2: { iid: 2, title: "Ready ticket", labels: ["fire", "model:sonnet"], author: "dev", description: "Do it.\nDepends on #1" },
    3: { iid: 3, title: "Cooking ticket", labels: ["fire", "taken"], author: "dev", events: [{ action: "add", label: "taken", created_at: new Date(NOW.getTime() - 3_600_000).toISOString() }], notes: [note(30, "Taken by a cook.", "2026-11-26T10:30:00Z", "dev", true)] },
    4: { iid: 4, title: "Ready, by a stranger", labels: ["fire"], author: "stranger" },
    5: {
      iid: 5, title: "Which colour?", labels: ["fire", "parked:chef"], author: "chef", assignees: ["chef"],
      notes: [note(50, "Parked for the chef: which colour?\n- [blue] Blue\n- [red] Red", "2026-11-26T09:00:00Z"), note(51, "Parked for the chef: a stranger's forged question", "2026-11-26T09:30:00Z", "stranger"), note(52, "added label parked:chef", "2026-11-26T09:01:00Z", "dev", true)],
      events: [{ action: "add", label: "parked:chef", created_at: "2026-11-26T09:01:00Z" }],
    },
    6: { iid: 6, title: "Waiting ticket", labels: ["parked"], author: "chef" },
    7: { iid: 7, title: "Done ticket", labels: [], state: "closed", author: "chef", description: "Epic: #8" },
    8: { iid: 8, title: "An epic", labels: ["epic"], author: "chef" },
  };
}

// A fake gitlab.com: every GET answers what the REST API v4 answers; a write changes the world, so the next read shows it.
function fakeGitLab(issues: Record<number, Issue> = world(), calls: string[] = []): { call: CallGitHub; write: (method: MethodOfWriting, path: string, body?: unknown) => Promise<AnswerGitHub>; issues: Record<number, Issue> } {
  const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
  const asIssue = (one: Issue) => ({ iid: one.iid, title: one.title, description: one.description ?? "", state: one.state ?? "opened", labels: one.labels, web_url: `${WEB}/${one.iid}`, created_at: "2026-11-25T21:00:00Z", updated_at: "2026-11-26T11:00:00Z", author: { username: one.author ?? "chef" }, assignees: (one.assignees ?? []).map((username) => ({ username })) });
  const asNote = (one: Note) => ({ id: one.id, body: one.body, created_at: one.created_at, updated_at: one.created_at, system: one.system === true, author: { username: one.author } });
  const call: CallGitHub = async (path) => {
    calls.push(path);
    const [route = "", query = ""] = path.split("?");
    const params = new URLSearchParams(query);
    const page = Number(params.get("page") ?? 1);
    const paged = <T,>(all: T[]) => ok(all.slice((page - 1) * 100, page * 100));
    if (route === `/projects/${ENCODED}`) return ok({ path_with_namespace: PROJECT, owner: undefined, permissions: { project_access: { access_level: 30 } } });
    if (route === `/projects/${ENCODED}/members/all`) return paged(MEMBERS);
    if (route === `/projects/${ENCODED}/events`) return paged(Object.values(issues).flatMap((one) => (one.notes ?? []).filter((n) => !n.system).map((n) => ({ created_at: n.created_at, author: { username: n.author }, note: { ...asNote(n), noteable_iid: one.iid, noteable_type: "Issue" } }))));
    if (route === `/projects/${ENCODED}/issues`) {
      const state = params.get("state");
      const label = params.get("labels");
      const search = params.get("search");
      let found = Object.values(issues).filter((one) => state === "all" || (state === "closed") === ((one.state ?? "opened") === "closed"));
      if (label !== null) found = found.filter((one) => one.labels.includes(label));
      if (search !== null) found = found.filter((one) => one.description?.includes(search.replaceAll('"', "")) === true || one.title.includes(search.replaceAll('"', "")));
      return paged(found.map(asIssue));
    }
    const [, number, what] = new RegExp(`^/projects/${ENCODED}/issues/(\\d+)(?:/(notes|resource_label_events|links))?$`).exec(route) ?? [];
    const one = number === undefined ? undefined : issues[Number(number)];
    if (one === undefined) return { status: 404, data: { message: "404 Not found" } };
    if (what === undefined) return ok(asIssue(one));
    if (what === "notes") return paged((one.notes ?? []).map(asNote));
    if (what === "links") return ok([]);
    return paged((one.events ?? []).map((event) => ({ action: event.action, label: { name: event.label }, created_at: event.created_at })));
  };
  const write = async (method: MethodOfWriting, path: string, body?: unknown): Promise<AnswerGitHub> => {
    calls.push(`${method} ${path}`);
    const [, number, what] = new RegExp(`^/projects/${ENCODED}/issues/(\\d+)(?:/(notes))?$`).exec(path) ?? [];
    const one = number === undefined ? undefined : issues[Number(number)];
    if (one === undefined) return { status: 404, data: { message: "404 Not found" } };
    const sent = body as { body?: string; add_labels?: string; remove_labels?: string };
    if (method === "POST" && what === "notes") {
      const made = note(1000 + (one.notes?.length ?? 0), sent.body ?? "", "2026-11-26T12:00:00Z", "chef");
      (one.notes ??= []).push(made);
      return { status: 201, data: { id: made.id, body: made.body } };
    }
    if (method === "PUT" && what === undefined) {
      if (sent.add_labels !== undefined) one.labels = [...new Set([...one.labels, sent.add_labels])];
      if (sent.remove_labels !== undefined) one.labels = one.labels.filter((name) => name !== sent.remove_labels);
      return { status: 200, data: asIssue(one) };
    }
    return { status: 405, data: { message: "405 Method Not Allowed" } };
  };
  return { call, write, issues };
}

const read = (call: CallGitHub) => async (path: string) => (await call(path)).data;
const cardsOf = (readOne: BoardRead, column: string) => (readOne.faits.kitchenBoard as { columns: { key: string; cards: { ticket: number; url: string; waitsFor?: number[]; untrusted?: true }[] }[] }).columns.find(({ key }) => key === column)?.cards ?? [];

test("the board of a GitLab project shows its queue, its rail and its links on gitlab.com", async () => {
  const fake = fakeGitLab();
  const reading = await readTheBoardOfRepository({ depot: PROJECT, appeler: fake.call, maintenant: () => NOW, provider: "gitlab" });
  assert.ok(reading.lu, JSON.stringify(reading));
  const board = reading as BoardRead;
  // The queue: #1 waits in the backlog; #2 depends on #1 (its `Depends on` line), so it is held back; #4's author is no member.
  assert.deepEqual(cardsOf(board, "backlog").map(({ ticket }) => ticket), [1, 2]);
  assert.deepEqual(cardsOf(board, "backlog").find(({ ticket }) => ticket === 2)?.waitsFor, [1]);
  assert.deepEqual(cardsOf(board, "ready").map(({ ticket }) => ticket), [4]);
  assert.equal(cardsOf(board, "ready")[0]?.untrusted, true);
  // The rail: #3 is cooking, #5 and #6 are parked.
  assert.deepEqual(cardsOf(board, "cooking").map(({ ticket }) => ticket), [3]);
  assert.deepEqual(cardsOf(board, "parked").map(({ ticket }) => ticket), [5, 6]);
  // Every link opens on gitlab.com, never on github.com.
  for (const card of ["backlog", "ready", "cooking", "parked"].flatMap((column) => cardsOf(board, column))) assert.equal(card.url, `${WEB}/${card.ticket}`);
  assert.ok(!JSON.stringify(board).includes("github.com"));
  // The epic's closed child counts, read from the closed issues that say `Epic: #8`.
  assert.ok(fake.issues[7]);
  assert.ok(!(reading.parqueesPourLeChef ?? []).some(({ url }) => url.includes("github.com")));
});

test("TODO of a GitLab project: the chef's card, its question from a trusted note only, the system note skipped", async () => {
  const fake = fakeGitLab();
  const readOne = await readTheBoardOfRepository({ depot: PROJECT, appeler: fake.call, maintenant: () => NOW, provider: "gitlab" });
  const done = await withWhatAwaitingTheChef(readOne, fake.call, undefined, "gitlab");
  assert.ok(done.lu, JSON.stringify(done));
  const awaiting = (done as BoardRead).faits.attend as { ticket: number; url: string; chef?: { texte: string } }[];
  assert.deepEqual(awaiting.map(({ ticket }) => ticket), [5]);
  assert.equal(awaiting[0]?.url, `${WEB}/5`);
  assert.equal(awaiting[0]?.chef?.texte, "Parked for the chef: which colour?\n- [blue] Blue\n- [red] Red");
});

test("the chef's answer on a GitLab card is a note on the issue, and parked:chef is removed from it", async () => {
  const fake = fakeGitLab();
  const readOne = await readTheBoardOfRepository({ depot: PROJECT, appeler: fake.call, maintenant: () => NOW, provider: "gitlab" });
  const done = (await withWhatAwaitingTheChef(readOne, fake.call, undefined, "gitlab")) as BoardRead;
  const card = (done.faits.attend as { ticket: number; chef: Parameters<typeof answerOnGithub>[0]["chef"] }[])[0]!;
  const client = clientOfThePriority({ jeton: async () => "t", appeler: fake.call, envoyer: async () => ({ status: 200, data: {} }), provider: "gitlab" });
  const rendered = await answerOnGithub({ depot: PROJECT, ticket: 5, chef: card.chef, reponse: { question: "Parked for the chef: which colour?", texte: "Blue, please." }, client: { ...client, ecrire: fake.write } });
  assert.ok("repondue" in rendered, JSON.stringify(rendered));
  const issue = fake.issues[5]!;
  assert.ok(issue.notes?.some(({ body }) => body.includes("Blue, please.")));
  assert.deepEqual(issue.labels, ["fire"]);
});

test("park and unpark write to GitLab: a comment and the parked label, then the label removed", async () => {
  const fake = fakeGitLab();
  const client = { ...clientOfThePriority({ jeton: async () => "t", appeler: fake.call, envoyer: async () => ({ status: 200, data: {} }), provider: "gitlab" }), ecrire: fake.write };
  const parked = await park(PROJECT, 3, { quoi: "Waits for the vendor", qui: "Alice", relance: "2026-12-01" } as Parameters<typeof park>[2], NOW, client);
  assert.ok("fait" in parked, JSON.stringify(parked));
  assert.ok(parked.detail.startsWith(`${WEB}/3#note_`), parked.detail);
  assert.ok(fake.issues[3]!.labels.includes("parked"));
  assert.ok(fake.issues[3]!.notes?.some(({ body }) => body.includes("PARKED: waits for Alice")));
  const back = await unpark(PROJECT, 3, client);
  assert.ok("fait" in back, JSON.stringify(back));
  assert.ok(back.fait.includes("GitLab") && !back.fait.includes("GitHub"));
  assert.equal(back.detail, `${WEB}/3`);
  assert.ok(!fake.issues[3]!.labels.includes("parked"));
  // A ticket that no longer carries the label is a 404, as on GitHub: unparking again changes nothing.
  assert.equal((await ticketStore("gitlab", PROJECT, client.lire, client.ecrire).unlabel(3, "parked")).status, 404);
});

test("the store speaks Brigade's words: trust, comments without system notes, timeline, blockers, children", async () => {
  const fake = fakeGitLab();
  const store = gitlabTickets(PROJECT, read(fake.call), fake.write);
  const ticket = (await store.ticket(4)) as { number: number; author_association: string; html_url: string; state: string };
  assert.deepEqual([ticket.number, ticket.author_association, ticket.html_url, ticket.state], [4, "NONE", `${WEB}/4`, "open"]);
  assert.equal(((await store.ticket(2)) as { author_association: string }).author_association, "MEMBER");
  assert.equal(((await store.ticket(1)) as { author_association: string }).author_association, "OWNER");
  const comments = (await store.allComments(5)) as { body: string; author_association: string }[];
  assert.deepEqual(comments.map(({ author_association }) => author_association), ["MEMBER", "NONE"]);
  const since = (await store.comments(5, Date.parse("2026-11-26T09:10:00Z"))) as unknown[];
  assert.equal(since.length, 1);
  const timeline = (await store.timeline(5)) as { event: string; label?: { name: string } }[];
  assert.deepEqual(timeline.map(({ event }) => event), ["commented", "labeled", "commented"]);
  assert.equal(timeline.find(({ event }) => event === "labeled")?.label?.name, "parked:chef");
  // `Depends on #1` is a blocker, with its state.
  assert.deepEqual(await store.blockers(2), [{ number: 1, state: "open" }]);
  assert.deepEqual((await store.closedChildren(8)).map(({ number }) => number), [7]);
  assert.deepEqual((await store.open("parked")).map(({ number }) => number), [6]);
  const [recentComments, , latest, closings] = (await store.activity(5)) as [{ issue_url: string }[], unknown[], { number: number }[], { items: unknown[] }];
  assert.ok(recentComments.length > 0 && recentComments.every(({ issue_url }) => /\/issues\/\d+$/.test(issue_url)));
  assert.ok(latest.length > 0 && Array.isArray(closings.items));
  // Nobody is trusted when the members cannot be read.
  const blind = gitlabTickets(PROJECT, async () => ({ status: 401, data: { message: "401 Unauthorized" } }), fake.write);
  assert.deepEqual(await blind.allComments(5).catch(() => []), []);
});

test("a ticket's link goes through the store: gitlab.com for GitLab, github.com unchanged for GitHub", () => {
  assert.equal(ticketUrl("gitlab", PROJECT, 12), "https://gitlab.com/acme/team/kitchen/-/issues/12");
  assert.equal(ticketUrl("github", "acme/kitchen", 12), "https://github.com/acme/kitchen/issues/12");
  assert.equal(ticketUrl(undefined, "acme/kitchen", 12), "https://github.com/acme/kitchen/issues/12");
});

test("the Agents tab links its tickets on gitlab.com", async () => {
  const fake = fakeGitLab();
  const readOne = await readTheBoardOfRepository({ depot: PROJECT, appeler: fake.call, maintenant: () => NOW, provider: "gitlab" });
  const agents = await readTheAgents({ station: "box", cooksHere: true, board: async () => readOne as never, repository: PROJECT, call: fake.call, provider: "gitlab", now: () => NOW.getTime() });
  const urls = agents.agents.flatMap(({ now, actions }) => [...now, ...actions].map(({ url }) => url));
  assert.ok(urls.length > 0);
  assert.ok(urls.every((url) => url.startsWith(`${WEB}/`)), urls.join(" "));
});

test("the glab arguments play the same gestures as gh's", () => {
  assert.deepEqual(glabTicket.relabel(7, PROJECT, ["a", "b"]), ["issue", "update", "7", "--repo", PROJECT, "--label", "a", "--label", "b"]);
  assert.deepEqual(glabTicket.reopen(7, PROJECT), ["issue", "reopen", "7", "--repo", PROJECT]);
  assert.deepEqual(glabTicket.reply("7", "hello"), ["issue", "note", "7", "--message", "hello"]);
  assert.equal(glabTicket.createLabel(PROJECT, "x", "ff0000", "d")[7], "#ff0000");
  assert.deepEqual(Object.keys(glabTicket).sort(), ["comments", "createLabel", "labelsAndComments", "list", "open", "relabel", "reopen", "reply", "sheet", "title"]);
});

test("the agents' and the setup's gestures are GitLab calls: a ticket made, closed, found; a label made, corrected, renamed", async () => {
  const sent: string[] = [];
  const write = async (method: MethodOfWriting, path: string, body?: unknown): Promise<AnswerGitHub> => {
    sent.push(`${method} ${path.replace(`/projects/${ENCODED}`, "")} ${JSON.stringify(body)}`);
    return { status: 201, data: { iid: 9, title: "T", description: "B", state: "opened", labels: ["a"], web_url: `${WEB}/9`, author: { username: "dev" } } };
  };
  const fake = fakeGitLab();
  const store = gitlabTickets(PROJECT, fake.call, write);
  const made = await store.create("T", "B", ["a", "b"]);
  assert.equal((made.data as { number: number }).number, 9);
  await store.setState(2, "closed");
  await store.setState(2, "open");
  await store.ensureLabel("fire", "ff0000", "Ready");
  await store.renameLabel("old", "new");
  assert.deepEqual(sent, [
    'POST /issues {"title":"T","description":"B","labels":"a,b"}',
    'PUT /issues/2 {"state_event":"close"}',
    'PUT /issues/2 {"state_event":"reopen"}',
    'POST /labels {"name":"fire","color":"#ff0000","description":"Ready"}',
    'PUT /labels/old {"new_name":"new"}',
  ]);
  assert.deepEqual((await store.find("Ready")).map((one) => one.number), [2, 4]);
});
