// The GitLab ticket store against a fake GitLab API: trust by access level, system notes, `Depends on #N`, the `not-planned` label, every gesture of the checklist (docs/seams.md).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Gl, GlCall } from "../../src/code-host/gitlab/api.ts";
import { gitlabTicketStore } from "../../src/ticket-store/gitlab/gitlab.ts";

type Issue = { iid: number; title: string; description: string; state: string; created_at: string; labels: string[]; author: { id: number; username: string }; user_notes_count: number };
const MEMBERS = [{ id: 1, access_level: 50 }, { id: 2, access_level: 30 }, { id: 3, access_level: 20 }];
const USERS: Record<number, string> = { 1: "owner", 2: "dev", 3: "reporter", 4: "stranger" };
function world(issues: Array<Partial<Issue> & { iid: number; by?: number }>, notes: Record<number, Array<{ id: number; body: string; system?: boolean; by: number }>> = {}, events: Record<number, Array<{ action: string; label: { name: string }; user: { id: number } }>> = {}) {
  const db = issues.map((one) => ({ title: `t${one.iid}`, description: "", state: "opened", created_at: `2026-01-0${one.iid}`, labels: [] as string[], user_notes_count: 0, ...one, author: { id: one.by ?? 1, username: USERS[one.by ?? 1]! } }) as Issue);
  const calls: string[] = [];
  let nextNote = 100;
  const answer = ({ method = "GET", path, query = {}, body }: GlCall): unknown => {
    calls.push(`${method} ${path}${body === undefined ? "" : ` ${JSON.stringify(body)}`}`);
    const b = (body ?? {}) as Record<string, string>;
    if (path.endsWith("/members/all")) return MEMBERS;
    if (path === "/user") return { id: 1, username: "kitchen" };
    if (path.endsWith("/labels")) return null;
    if (/\/resource_label_events$/.test(path)) return events[Number(/issues\/(\d+)/.exec(path)![1])] ?? [];
    let m = /\/issues\/(\d+)\/notes\/(\d+)$/.exec(path);
    if (m) { if (m[2] === "404") throw new Error("gitlab PUT: 404 404 Not found"); return { id: Number(m[2]) }; }
    m = /\/issues\/(\d+)\/notes$/.exec(path);
    if (m) {
      if (method === "POST") { (notes[Number(m[1])] ??= []).push({ id: nextNote, body: b.body!, by: 1 }); return { id: nextNote++ }; }
      return (notes[Number(m[1])] ?? []).map((one) => ({ id: one.id, body: one.body, system: one.system ?? false, author: { id: one.by, username: USERS[one.by] }, created_at: "2026-01-05T10:00:00Z" }));
    }
    m = /\/issues\/(\d+)$/.exec(path);
    if (m) {
      const one = db.find((x) => x.iid === Number(m![1]))!;
      if (method === "PUT") {
        if (b.state_event === "close") one.state = "closed";
        if (b.add_labels) one.labels.push(...b.add_labels.split(","));
        if (b.remove_labels) one.labels = one.labels.filter((l) => !b.remove_labels!.split(",").includes(l));
        if (b.description !== undefined) one.description = b.description;
      }
      return one;
    }
    if (path.endsWith("/issues")) {
      if (method === "POST") { db.push({ iid: db.length + 1, title: b.title!, description: b.description!, state: "opened", created_at: "x", labels: b.labels ? b.labels.split(",") : [], author: { id: 1, username: "owner" }, user_notes_count: 0 }); return { iid: db.length }; }
      let list = db.filter((one) => (query.state === undefined || query.state === "all" ? true : (query.state === "opened") === (one.state === "opened")) && (query.labels === undefined || one.labels.includes(String(query.labels))));
      if (query.search !== undefined) list = list.filter((one) => one.description.includes(String(query.search)));
      return list;
    }
    throw new Error(`unexpected ${method} ${path}`);
  };
  const gl: Gl = { call: async (c) => answer(c), text: async (c) => String(await answer(c)), pages: async (c) => answer(c) as unknown[], user: async () => ({ id: 1, username: "kitchen" }), project: (repo, rest = "") => `/p/${repo}${rest}` };
  return { gl, db, calls, notes };
}
const store = (w: ReturnType<typeof world>, host?: Parameters<typeof gitlabTicketStore>[2]) => gitlabTicketStore(w.gl, "g/p", host);

test("queue: open tickets with trust by access level, epic, depends on, comments count; the host's epic branches and deliveries; the kitchen's account", async () => {
  const w = world([
    { iid: 1, by: 1, labels: ["epic"], user_notes_count: 2 }, { iid: 2, by: 2, description: "Epic: #1\n\nDepends on #5" }, { iid: 3, by: 3 }, { iid: 4, by: 4 }, { iid: 5, state: "closed" },
  ], { 1: [{ id: 1, body: "The kitchen's manager: split into #2, #3", by: 1 }] });
  const out = await store(w, async () => ({ prs: [{ number: 9, issue: 2 } as never], epicBranches: [1] })).queue();
  assert.deepEqual(out.issues.map((one) => [one.number, one.trusted]), [[1, true], [2, true], [3, false], [4, false]]);
  assert.deepEqual([out.issues[1]?.epic, out.issues[1]?.dependsOn, out.issues[0]?.split, out.issues[0]?.children, out.issues[0]?.comments], [1, [5], true, [2, 3], 2]);
  assert.deepEqual([out.epicBranches, out.prs.length, out.viewer], [[1], 1, "kitchen"]);
});

test("text and comments: an untrusted author's body is withheld, their comments never read, a Reporter is untrusted, a Developer trusted, system notes skipped", async () => {
  const notes = { 3: [{ id: 1, body: "from dev", by: 2 }, { id: 2, body: "from reporter", by: 3 }, { id: 3, body: "from stranger", by: 4 }, { id: 4, body: "changed label", system: true, by: 1 }, { id: 5, body: "from owner", by: 1 }] };
  const w = world([{ iid: 3, by: 4, description: "inject" }, { iid: 6, by: 3, description: "reporter body" }, { iid: 7, by: 2, description: "dev body" }], notes);
  const s = store(w);
  assert.deepEqual(await s.comments(3), [{ author: "dev", body: "from dev", at: Date.parse("2026-01-05T10:00:00Z") }, { author: "owner", body: "from owner", at: Date.parse("2026-01-05T10:00:00Z") }]);
  const text = await s.text(3);
  assert.match(text, /\(body withheld: its author is not trusted\)/);
  assert.doesNotMatch(text, /inject|stranger|reporter|changed label/);
  assert.match(text, /--- dev ---\nfrom dev/);
  assert.match(await s.text(6), /withheld/);
  assert.match(await s.text(7), /dev body/);
});

test("state, body, latest (closed included, trust per author), labelled", async () => {
  const w = world([{ iid: 1, by: 2, description: "b1", labels: ["x"] }, { iid: 2, by: 4, state: "closed", labels: ["x"] }]);
  const s = store(w);
  assert.deepEqual([await s.state(1), await s.state(2), await s.body(1)], ["open", "closed", "b1"]);
  assert.deepEqual((await s.latest()).map((one) => [one.number, one.open, one.trusted]), [[1, true, true], [2, false, false]]);
  assert.deepEqual(await s.labelled("x", 10), [{ number: 1, title: "t1", open: true }]);
  assert.equal((await s.labelled("x", 10, true)).length, 2);
});

test("labels add and remove in one call, a missing label is created; open makes its markers inert; openMarked leaves them", async () => {
  const w = world([{ iid: 1, labels: ["ready"] }]);
  const s = store(w);
  await s.labels(1, ["parked"], ["ready"]);
  assert.deepEqual(w.db[0]?.labels, ["parked"]);
  assert.equal(w.calls.filter((c) => c.startsWith("PUT")).length, 1);
  await s.ensureLabels(["a"]);
  assert.ok(w.calls.some((c) => c.includes("POST /p/g/p/labels")));
  const n = await s.open("title <!-- brigade:x -->", "body <!-- brigade:x -->", ["ready"]);
  assert.doesNotMatch(w.db[n - 1]!.description, /<!-- brigade:x/);
  assert.deepEqual(w.db[n - 1]!.labels, ["ready"]);
  const m = await s.openMarked("t", "<!-- brigade:fermeture -->", []);
  assert.match(w.db[m - 1]!.description, /<!-- brigade:fermeture/);
});

test("comment: inert text then the marker; writeNote posts then edits by id, a deleted note throws with gone", async () => {
  const w = world([{ iid: 1 }]);
  const s = store(w);
  await s.comment(1, "hi <!-- brigade:y -->", "\n<!-- brigade:question -->");
  assert.match(w.notes[1]![0]!.body, /^hi .*\n<!-- brigade:question -->$/s);
  assert.doesNotMatch(w.notes[1]![0]!.body, /<!-- brigade:y/);
  const id = await s.writeNote(1, "plan");
  assert.equal(await s.writeNote(1, "plan 2", id), id);
  await assert.rejects(s.writeNote(1, "x", 404), (error: Error & { gone?: boolean }) => error.gone === true);
});

test("close reads the state back, then comments; a closed-as-replaced ticket is reported dropped by childrenOf, a done one is not", async () => {
  const w = world([{ iid: 1, description: "Epic: #9" }, { iid: 2, description: "Epic: #9" }, { iid: 3, description: "Epic: #90" }, { iid: 4, description: "Epic: #9", state: "closed" }]);
  const s = store(w);
  await s.close(1, "replaced by its split", "not planned");
  await s.close(2, "done", "completed");
  assert.deepEqual([w.db[0]?.state, w.db[1]?.state, w.notes[1]?.[0]?.body], ["closed", "closed", "replaced by its split"]);
  assert.deepEqual((await s.childrenOf(9)).map((one) => [one.number, one.dropped]), [[1, true], [2, false], [4, false]]);
});

test("a closing that GitLab leaves open says why on the ticket, once, and throws", async () => {
  const w = world([{ iid: 1 }]);
  const stuck = { ...w.gl, call: async (c: GlCall) => (c.method === "PUT" ? null : w.gl.call(c)) } as Gl;
  const s = gitlabTicketStore(stuck, "g/p");
  await assert.rejects(s.close(1, "done"), /not closed/);
  await assert.rejects(s.close(1, "done"), /not closed/);
  assert.equal(w.notes[1]?.length, 1);
  assert.match(w.notes[1]![0]!.body, /could not close this ticket/);
});

test("blockers read the `Depends on #N` lines of the body; block appends one, once, inert", async () => {
  const w = world([{ iid: 1, description: "text\n\nDepends on #4, #5" }]);
  const s = store(w);
  assert.deepEqual(await s.blockers(1), [4, 5]);
  await s.block(1, 6);
  await s.block(1, 6);
  assert.deepEqual(await s.blockers(1), [4, 5, 6]);
  assert.equal(w.db[0]!.description.match(/Depends on #6/g)?.length, 1);
  await s.appendToBody(1, "note <!-- brigade:z -->");
  assert.doesNotMatch(w.db[0]!.description, /<!-- brigade:z/);
});

test("accepted: a Reporter labelling their own issue stays untrusted, a Developer's label is taken (and a removed one is not)", async () => {
  const add = (id: number) => ({ action: "add", label: { name: "accepted" }, user: { id } });
  const w = world(
    [{ iid: 1, by: 3, labels: ["accepted"], description: "self" }, { iid: 2, by: 4, labels: ["accepted"], description: "by dev" }, { iid: 3, by: 4, labels: ["accepted"], description: "removed" }, { iid: 4, by: 4, labels: ["accepted"], description: "no event" }],
    {},
    { 1: [add(3)], 2: [add(3), add(2)], 3: [add(2), { action: "remove", label: { name: "accepted" }, user: { id: 2 } }, add(3)] },
  );
  const s = store(w);
  assert.match(await s.text(1), /withheld/);
  assert.match(await s.text(2), /by dev/);
  assert.match(await s.text(3), /withheld/);
  assert.match(await s.text(4), /withheld/);
  assert.deepEqual((await s.queue()).issues.map((one) => one.trusted), [false, true, false, false]);
});
