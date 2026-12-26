// The conversation gist (#6404): the format, a message answered once with two stations reading, a file over the limit refused.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AWAITING_EVERY_MS, READ_EVERY_MS, conversationChannel, type Transport } from "../../src/second/channel/conversation-channel.ts";
import { FILE_MAIN, MAX_ATTACHMENT_BYTES, Refused, addMessage, newId, parseClaim, parseMain, parseMessage, parseResult, readConversation, serializeMain, serializeMessage } from "../../src/second/channel/conversation.ts";

// An in-memory GitHub: gists with files, an ETag that changes on each write, and a count of the readings that were not a 304.
function fakeGitHub() {
  const gists = new Map<string, { createdAt: string; files: Record<string, string>; version: number }>();
  const stats = { full: 0, notModified: 0 };
  let next = 100;
  const transport: Transport = {
    async list() {
      return [...gists].map(([id, g]) => ({ id, createdAt: g.createdAt, fileNames: Object.keys(g.files) }));
    },
    async read(id, etag) {
      const g = gists.get(id);
      if (g === undefined) return null;
      if (etag === `v${g.version}`) {
        stats.notModified++;
        return { notModified: true };
      }
      stats.full++;
      return { files: { ...g.files }, etag: `v${g.version}` };
    },
    async create(files) {
      const id = String(next++);
      gists.set(id, { createdAt: new Date(1_700_000_000_000 + next * 1000).toISOString(), files: { ...files }, version: 1 });
      return id;
    },
    async update(id, files) {
      const g = gists.get(id)!;
      Object.assign(g.files, files);
      g.version++;
    },
  };
  return { gists, stats, transport };
}

let counter = 0;
const T0 = 1_700_000_000_000;
function make(transport: Transport, over: Partial<Parameters<typeof conversationChannel>[0]> & { clock?: { t: number } } = {}) {
  const clock = over.clock ?? { t: T0 };
  return conversationChannel({
    transport,
    project: "123456",
    where: "station",
    now: () => clock.t,
    quotaPause: () => false,
    random: () => `r${String(counter++).padStart(3, "0")}x`,
    sleep: async () => {},
    ...over,
  });
}

const ID = newId(T0, "abcd");
const AT = new Date(T0).toISOString();

test("parsing checks every field, ignores unknown fields and refuses the rest", () => {
  const good = serializeMessage({ id: ID, author: "chef", where: "phone", at: AT, text: "hello", files: [], replyTo: null });
  assert.equal(parseMessage(good)?.text, "hello");
  assert.equal(parseMessage(JSON.stringify({ ...JSON.parse(good), extra: { a: 1 } }))?.id, ID);
  for (const bad of [{ author: "robot" }, { where: "moon" }, { at: "not a time" }, { text: 3 }, { id: "x" }, { files: [{ name: "a", type: "image/png", bytes: 1, file: "file-other-0.b64" }] }, { author: "chef", replyTo: ID }]) {
    assert.equal(parseMessage(JSON.stringify({ ...JSON.parse(good), ...bad })), null, JSON.stringify(bad));
  }
  assert.equal(parseMessage("not json"), null);
  assert.equal(parseMessage("[]"), null);
  assert.equal(parseMain(JSON.stringify({ format: 1, marker: "brigade-conversation", project: "42", more: true }))?.project, "42");
  assert.equal(parseMain(JSON.stringify({ format: 1, marker: "brigade-conversation", project: "my-repo" })), null);
  assert.equal(parseMain(JSON.stringify({ format: 2, marker: "brigade-conversation", project: "42" })), null);
  assert.equal(parseClaim(JSON.stringify({ message: ID, station: "Bad Station", at: AT })), null);
  assert.equal(parseResult(JSON.stringify({ message: ID, state: "failed", station: "s1", at: AT })), null, "a failure needs its reason");
  assert.equal(parseResult(JSON.stringify({ message: ID, state: "failed", reason: "no engine", station: "s1", at: AT }))?.reason, "no engine");
  assert.throws(() => serializeMain("a name"), /numeric/);
});

test("a file over the limit is refused with its reason, and one at the limit is kept", () => {
  // 4 base64 characters hold 3 bytes: 6990508 characters are 5242881 bytes, one over.
  const big = "A".repeat(6_990_508);
  assert.throws(() => addMessage({ id: ID, author: "chef", where: "phone", at: AT, text: "", offered: [{ name: "big.jpg", type: "image/jpeg", base64: big }] }), (error: unknown) => {
    assert.ok(error instanceof Refused);
    assert.match(error.message, /big\.jpg is \d+ bytes, over the limit of 5242880 bytes \(5 MiB\)/);
    return true;
  });
  const exact = `${"A".repeat(6_990_506)}==`;
  const files = addMessage({ id: ID, author: "chef", where: "phone", at: AT, text: "", offered: [{ name: "ok.jpg", type: "image/jpeg", base64: exact }] });
  assert.equal(parseMessage(files[`message-${ID}.json`]!)?.files[0]?.bytes, MAX_ATTACHMENT_BYTES - 1);
  assert.throws(() => addMessage({ id: ID, author: "chef", where: "phone", at: AT, text: "x".repeat(9000) }), /text is over/);
  assert.throws(() => addMessage({ id: ID, author: "chef", where: "phone", at: AT, text: "", offered: [{ name: "a", type: "image/png", base64: "not base64!" }] }), /not valid base64/);
});

test("the channel refuses a file over the limit before writing anything", async () => {
  const gh = fakeGitHub();
  const chef = make(gh.transport, { where: "phone" });
  await assert.rejects(chef.post({ text: "look", offered: [{ name: "big.jpg", type: "image/jpeg", base64: "A".repeat(6_990_508) }] }), Refused);
  assert.equal(gh.gists.size, 0);
});

test("the chef posts, a station claims and answers, the chef reads the state; the gist is found by its project", async () => {
  const gh = fakeGitHub();
  // A gist of another project is never picked.
  await gh.transport.create({ [FILE_MAIN]: serializeMain("999") });
  const chef = make(gh.transport, { where: "phone" });
  const posted = await chef.post({ text: "hello", offered: [{ name: "p.png", type: "image/png", base64: "QUJD" }] });
  assert.equal(gh.gists.size, 2);
  assert.equal(await chef.attachment(posted, 0), "QUJD");

  const station = make(gh.transport, { station: "s1" });
  assert.equal((await station.read()).conversation?.entries[0]?.state?.state, "waiting");
  assert.equal(await station.claim(posted), true);
  const answer = await station.answer(posted, { text: "hi chef" });

  const clock = { t: T0 + READ_EVERY_MS * 2 };
  const again = make(gh.transport, { where: "computer", clock });
  const entries = (await again.read()).conversation!.entries;
  assert.deepEqual(entries.map((e) => [e.message.author, e.message.where, e.state?.state ?? null]), [["chef", "phone", "answered"], ["second", "station", null]]);
  assert.equal(entries[1]?.message.replyTo, posted);
  assert.equal(entries[0]?.state?.state === "answered" && entries[0].state.answer, answer);
  assert.equal(again.waiting().length, 0);
});

test("two stations of a project never answer the same message twice", async () => {
  const gh = fakeGitHub();
  const chef = make(gh.transport, { where: "phone" });
  const posted = await chef.post({ text: "question" });
  // Both stations write their claim before either reads it back: the settle wait is where the other's claim lands.
  const clock = { t: T0 + 1000 };
  const barrier: Array<() => void> = [];
  const sleep = () => new Promise<void>((resolve) => { barrier.push(resolve); if (barrier.length === 2) barrier.forEach((go) => go()); });
  const a = make(gh.transport, { station: "alpha", clock, sleep });
  const b = make(gh.transport, { station: "bravo", clock, sleep });
  const [won1, won2] = await Promise.all([a.claim(posted), b.claim(posted)]);
  assert.deepEqual([won1, won2].sort(), [false, true]);
  const [winner, loser] = won1 ? [a, b] : [b, a];
  await assert.rejects(loser.answer(posted, { text: "me too" }), /not claimed/);
  await winner.answer(posted, { text: "once" });
  // After the answer, neither can claim or answer again.
  assert.equal(await a.claim(posted), false);
  assert.equal(await b.claim(posted), false);
  await assert.rejects(winner.answer(posted, { text: "twice" }), /already answered/);
  const answers = [...gh.gists.values()][0]!.files;
  assert.equal(Object.keys(answers).filter((n) => n.startsWith("message-")).length, 2, "the chef's message and one answer");
});

test("a claim of a station that died ends after its time, and another station takes the message", async () => {
  const gh = fakeGitHub();
  const clock = { t: T0 };
  const posted = await make(gh.transport, { where: "phone", clock }).post({ text: "q" });
  const dead = make(gh.transport, { station: "dead", clock });
  assert.equal(await dead.claim(posted), true);
  clock.t += 11 * 60_000;
  const other = make(gh.transport, { station: "other", clock });
  assert.equal(await other.claim(posted), true);
  await assert.rejects(dead.answer(posted, { text: "late" }), /not claimed/);
});

test("a failed message keeps its reason, and the reading follows the rules (once a minute, faster while awaiting, never during the pause)", async () => {
  const gh = fakeGitHub();
  const clock = { t: T0 };
  let paused = false;
  const chef = make(gh.transport, { where: "phone", clock, quotaPause: () => paused });
  const idle = make(gh.transport, { where: "computer", clock, quotaPause: () => paused });
  assert.equal((await idle.read()).status, "no-gist");
  clock.t += READ_EVERY_MS;
  assert.equal((await idle.read()).status, "no-gist");
  const posted = await chef.post({ text: "q" });
  clock.t += 1000;
  assert.equal((await idle.read()).status, "throttled", "a minute has not passed");
  clock.t += READ_EVERY_MS;
  assert.equal((await idle.read()).status, "fresh");
  clock.t += AWAITING_EVERY_MS;
  assert.equal((await idle.read()).status, "unchanged", "awaiting an answer: read again after the short delay, a 304 this time");
  clock.t += AWAITING_EVERY_MS - 1;
  assert.equal((await idle.read()).status, "throttled");
  paused = true;
  clock.t += READ_EVERY_MS * 5;
  assert.equal((await idle.read()).status, "paused");
  paused = false;

  const station = make(gh.transport, { station: "s1", clock });
  await station.read();
  assert.equal(await station.claim(posted), true);
  await station.fail(posted, "no engine is signed in");
  clock.t += AWAITING_EVERY_MS;
  const state = (await idle.read()).conversation!.entries[0]!.state;
  assert.deepEqual(state, { state: "failed", reason: "no engine is signed in" });
  clock.t += AWAITING_EVERY_MS;
  assert.equal((await idle.read()).status, "throttled", "no answer is awaited any more: back to once a minute");
  assert.equal(readConversation({ [FILE_MAIN]: serializeMain("123456", true) }), null, "a replaced gist is not read");
});

test("on a gist GitHub truncated, nothing is read, claimed or answered again, and a post that passes 300 files is refused", async () => {
  const gh = fakeGitHub();
  const posted = await make(gh.transport, { where: "phone" }).post({ text: "q" });
  const station = make(gh.transport, { station: "s1" });
  assert.equal(await station.claim(posted), true);
  await station.answer(posted, { text: "done" });
  // GitHub now returns the first 300 files only: the result file is among the dropped ones.
  const truncating: Transport = {
    ...gh.transport,
    async read(id, etag) {
      const reading = await gh.transport.read(id, etag);
      if (reading === null || reading.notModified === true) return reading;
      const files = Object.fromEntries(Object.entries(reading.files).filter(([name]) => !name.startsWith("result-")));
      return { ...reading, files, truncated: true };
    },
  };
  const other = make(truncating, { station: "s2", clock: { t: T0 + READ_EVERY_MS * 2 } });
  await assert.rejects(other.read(), /more than 300 files/);
  await assert.rejects(other.claim(posted), /more than 300 files/);
  await assert.rejects(other.answer(posted, { text: "again" }), /more than 300 files/);
  await assert.rejects(other.fail(posted, "no"), /more than 300 files/);
  const answers = Object.keys([...gh.gists.values()][0]!.files).filter((n) => n.startsWith("message-") && n !== `message-${posted}.json`);
  assert.equal(answers.length, 1, "one answer only");

  const full = fakeGitHub();
  const id = await full.transport.create({ [FILE_MAIN]: serializeMain("123456"), ...Object.fromEntries(Array.from({ length: 299 }, (_, i) => [`x${i}.txt`, "x"])) });
  await assert.rejects(make(full.transport, { where: "phone" }).post({ text: "one more" }), /300 at most/);
  assert.equal(Object.keys(full.gists.get(id)!.files).length, 300);
});
