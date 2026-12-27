// The phone's Second screen (#6407): a project's conversation with its second, read and written in the channel gist
// (docs/runtime/conversation-channel.md). A fake GitHub holds the gists; the phone's module opens the channel on it. Tests: a send
// reaches the gist, the answer comes in the same state, a message the computer wrote appears, each error is a state with its reason,
// and the reading rates (15 seconds while an answer is awaited, never during the quota pause).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { API_GITHUB, type AnswerGitHub } from "../../src/account/board/client.ts";
import { openTheSecondOfPhone } from "../../src/account/second/second-phone.ts";
import type { SecondOfPhone } from "../../../runtime/src/shared/second-of-phone.ts";
import { MAX_ATTACHMENT_BYTES, addMessage, markAnswered, markFailed, newId, serializeMain } from "../../../runtime/src/shared/conversation.ts";

const START = Date.parse("2026-12-26T09:00:00.000Z");
const REPOSITORY = "acme/widgets";
const ID = 4242;

type Gist = { createdAt: string; files: Record<string, string> };
type World = { cut: Set<string>; gists: Record<string, Gist>; repositories: Record<string, number>; failing: Set<string>; writes: { method: string; path: string; body: unknown }[]; reads: string[] };

const world = (): World => ({ cut: new Set(), gists: {}, repositories: { [REPOSITORY]: ID }, failing: new Set(), writes: [], reads: [] });
const at = (ms: number) => new Date(START + ms).toISOString();
const idAt = (ms: number, random: string) => newId(START + ms, random);

// A conversation gist already holding messages: the chef's from the computer, answered by a station.
function conversationGist(files: Record<string, string> = {}): Gist {
  return { createdAt: at(-3_600_000), files: { "brigade-conversation.json": serializeMain(String(ID)), ...files } };
}

// The fake GitHub behind the phone's client: lists, reads with ETags, creates and updates gists, names a repository by its ID.
function github(w: World) {
  const call = async (path: string, headers?: Record<string, string>): Promise<AnswerGitHub> => {
    w.reads.push(path);
    if (w.failing.has("read")) throw new Error("the network is down");
    if (path.startsWith("/gists?")) return { status: 200, data: /[?&]page=1(&|$)/.test(path) ? Object.entries(w.gists).map(([id, gist]) => ({ id, created_at: gist.createdAt, files: Object.fromEntries(Object.keys(gist.files).map((name) => [name, { filename: name }])) })) : [] };
    const gist = /^\/gists\/([^/?]+)$/.exec(path)?.[1];
    if (gist !== undefined) {
      const found = w.gists[gist];
      if (found === undefined) return { status: 404, data: { message: "Not Found" } };
      const etag = `"${gist}-${JSON.stringify(found.files).length}"`;
      if (headers?.["If-None-Match"] === etag) return { status: 304, data: null };
      return { status: 200, etag, data: { id: gist, files: Object.fromEntries(Object.entries(found.files).map(([name, content]) => [name, w.cut.has(name) ? { filename: name, content: content.slice(0, 8), truncated: true, raw_url: `https://gist.example/${gist}/${name}` } : { filename: name, content }])) } };
    }
    const repository = /^\/repos\/(.+)$/.exec(path)?.[1];
    if (repository !== undefined) return w.repositories[repository] === undefined ? { status: 404, data: { message: "Not Found" } } : { status: 200, data: { id: w.repositories[repository], full_name: repository } };
    return { status: 404, data: { message: "Not Found" } };
  };
  const write = async (method: string, path: string, body: unknown): Promise<AnswerGitHub> => {
    w.writes.push({ method, path, body });
    if (w.failing.has("write")) return { status: 403, data: { message: "Resource not accessible by personal access token" } };
    const files = Object.fromEntries(Object.entries((body as { files: Record<string, { content: string }> }).files).map(([name, file]) => [name, file.content]));
    if (method === "POST") {
      const id = `g${Object.keys(w.gists).length + 1}`;
      w.gists[id] = { createdAt: at(0), files };
      return { status: 201, data: { id } };
    }
    const id = /\/gists\/(.+)$/.exec(path)?.[1] ?? "";
    Object.assign(w.gists[id]!.files, files);
    return { status: 200, data: { id } };
  };
  return { call, write };
}

// A station that serves the project, as its gist says it: `brigade-station.json`, with a last sign of life.
const station = (lastSeenMs: number, extra: Record<string, unknown> = {}): Gist => ({
  createdAt: at(-86_400_000),
  files: { "brigade-station.json": JSON.stringify({ brigade: "station", nom: "cuisine", machine: "box", version: "1.0.0", projets: [REPOSITORY], signeDeVie: at(lastSeenMs), cadenceMs: 30_000, arreteeLe: null, appairage: null, echus: [], ...extra }) },
});

function open(w: World, options: { pause?: () => number | null } = {}) {
  const clock = { ms: START };
  const said: SecondOfPhone[] = [];
  const timers: { doIt: () => void; ms: number; cancelled: boolean }[] = [];
  let counter = 0;
  const fake = github(w);
  const second = openTheSecondOfPhone({
    appeler: fake.call,
    ecrire: async (method, path, body) => fake.write(method, path, body),
    lireBrut: async (url) => {
      const [, gist = "", name = ""] = /^https:\/\/gist\.example\/([^/]+)\/(.+)$/.exec(url) ?? [];
      return w.gists[gist]?.files[name] ?? "";
    },
    depot: (project) => (project === "widgets" ? REPOSITORY : undefined),
    pauseJusqua: options.pause ?? (() => null),
    maintenant: () => clock.ms,
    dire: (_project, state) => said.push(structuredClone(state)),
    hasard: () => `phone${String(++counter).padStart(3, "0")}`,
    planifier: (doIt, ms) => {
      const timer = { doIt, ms, cancelled: false };
      timers.push(timer);
      return () => void (timer.cancelled = true);
    },
  });
  return { second, clock, said, timers, last: () => said.at(-1) as SecondOfPhone, planned: () => timers.filter(({ cancelled }) => !cancelled).at(-1) };
}

describe("the Second screen reads the project's channel", () => {
  test("a conversation read: the chef's messages and the second's, oldest first, each with where it was written", async () => {
    const w = world();
    const first = idAt(-600_000, "aaaa");
    const answer = idAt(-540_000, "bbbb");
    const chef = { id: first, author: "chef" as const, where: "computer" as const, at: at(-600_000), text: "Why was #12 sent back?" };
    w.gists.c1 = conversationGist({
      ...addMessage(chef),
      ...markAnswered({ ...chef, files: [], replyTo: null }, { id: answer, where: "station", at: at(-540_000), text: "The SIRET field **refuses** it: see [the PR](https://github.com/acme/widgets/pull/9)." }, "cuisine"),
    });
    w.gists.s1 = station(-10_000);
    const { second, last } = open(w);
    await second.regarder("widgets");
    assert.deepEqual(last().messages.map(({ de, ou, texte }) => [de, ou, texte]), [
      ["chef", "computer", "Why was #12 sent back?"],
      ["second", "station", "The SIRET field **refuses** it: see [the PR](https://github.com/acme/widgets/pull/9)."],
    ]);
    assert.equal(last().messages[0]?.etat, "answered");
    assert.equal(last().attend, false);
    assert.equal(last().sansStation, false);
  });

  test("a project with no channel yet reads as an empty conversation, and nothing is created by reading", async () => {
    const w = world();
    const { second, last } = open(w);
    await second.regarder("widgets");
    assert.equal(last().lue, true);
    assert.deepEqual(last().messages, []);
    assert.deepEqual(w.writes, []);
  });

  test("send posts the chef's message to the channel; while the answer is awaited the screen reads every 15 seconds, and the answer appears in the same state", async () => {
    const w = world();
    w.gists.s1 = station(-5_000);
    const { second, last, clock, planned } = open(w);
    await second.regarder("widgets");
    assert.equal(planned()?.ms, 60_000);
    await second.envoyer("widgets", "Move the message under the field");
    // The gist was created (secret) with its marker, then the message was written to it.
    assert.equal(w.writes[0]?.method, "POST");
    assert.equal((w.writes[0]?.body as { public: boolean }).public, false);
    const conversationId = Object.keys(w.gists).find((id) => "brigade-conversation.json" in w.gists[id]!.files) as string;
    assert.ok(Object.keys(w.gists[conversationId]!.files).some((name) => /^message-.+\.json$/.test(name)));
    assert.deepEqual(last().messages.map(({ de, ou, texte, etat }) => [de, ou, texte, etat]), [["chef", "phone", "Move the message under the field", "waiting"]]);
    assert.equal(last().attend, true);
    assert.equal(planned()?.ms, 15_000);
    // A station answers; the next reading shows the answer without leaving the screen, and the faster rate ends.
    const chefId = last().messages[0]!.id;
    const files = w.gists[conversationId]!.files;
    const message = JSON.parse(files[`message-${chefId}.json`]!);
    Object.assign(files, markAnswered({ ...message, files: [], replyTo: null }, { id: idAt(20_000, "ssss"), where: "station", at: at(20_000), text: "Done: it sits under the field now." }, "cuisine"));
    clock.ms += 16_000;
    await second.regarder("widgets");
    assert.deepEqual(last().messages.map(({ de, texte, etat }) => [de, texte, etat]), [
      ["chef", "Move the message under the field", "answered"],
      ["second", "Done: it sits under the field now.", undefined],
    ]);
    assert.equal(last().attend, false);
    assert.equal(planned()?.ms, 60_000);
  });

  test("a message the computer wrote appears at the next reading, and the screen awaits its answer too", async () => {
    const w = world();
    w.gists.c1 = conversationGist();
    w.gists.s1 = station(-5_000);
    const { second, last, clock } = open(w);
    await second.regarder("widgets");
    assert.deepEqual(last().messages, []);
    Object.assign(w.gists.c1.files, addMessage({ id: idAt(1_000, "cccc"), author: "chef", where: "computer", at: at(1_000), text: "Written from the computer" }));
    clock.ms += 61_000;
    await second.regarder("widgets");
    assert.deepEqual(last().messages.map(({ ou, texte }) => [ou, texte]), [["computer", "Written from the computer"]]);
    assert.equal(last().attend, true);
  });
});

describe("each state says its reason", () => {
  test("no station of the project is running: said, and a stopped station or one that serves another project does not count", async () => {
    const w = world();
    w.gists.c1 = conversationGist();
    w.gists.old = station(-3_600_000);
    w.gists.other = station(-1_000, { projets: ["acme/gadgets"] });
    w.gists.stopped = station(-1_000, { arreteeLe: at(0) });
    w.gists.phone = station(-1_000, { cuisine: false });
    const { second, last } = open(w);
    await second.regarder("widgets");
    assert.equal(last().sansStation, true);
  });

  test("a failed answer is the result's reason, shown on the chef's message", async () => {
    const w = world();
    const id = idAt(-60_000, "dddd");
    const chef = { id, author: "chef" as const, where: "phone" as const, at: at(-60_000), text: "Please do it" };
    w.gists.c1 = conversationGist({ ...addMessage(chef), ...markFailed({ ...chef, files: [], replyTo: null }, "claude exited with code 1", "cuisine", at(-30_000)) });
    w.gists.s1 = station(-1_000);
    const { second, last } = open(w);
    await second.regarder("widgets");
    assert.deepEqual([last().messages[0]?.etat, last().messages[0]?.raison, last().attend], ["failed", "claude exited with code 1", false]);
  });

  test("a send that did not go through keeps the text and says why; a retry sends it again", async () => {
    const w = world();
    w.gists.c1 = conversationGist();
    const { second, last } = open(w);
    await second.regarder("widgets");
    w.failing.add("write");
    await second.envoyer("widgets", "Keep this text");
    assert.match(last().envoi?.raison ?? "", /did not reach GitHub: GitHub refused the message to the second \(HTTP 403\)/);
    assert.equal(last().envoi?.texte, "Keep this text");
    assert.deepEqual(last().messages, []);
    w.failing.delete("write");
    await second.envoyer("widgets", last().envoi!.texte);
    assert.equal(last().envoi, undefined);
    assert.deepEqual(last().messages.map(({ texte }) => texte), ["Keep this text"]);
  });

  test("a message over the limit is refused with the channel's reason, nothing written", async () => {
    const w = world();
    w.gists.c1 = conversationGist();
    const { second, last } = open(w);
    await second.regarder("widgets");
    await second.envoyer("widgets", "x".repeat(9 * 1024));
    assert.match(last().envoi?.raison ?? "", /8192|8 KiB|limit/i);
    assert.deepEqual(w.writes, []);
  });

  test("a reading that fails says why and keeps the conversation read before; the next reading clears it", async () => {
    const w = world();
    const id = idAt(-60_000, "eeee");
    w.gists.c1 = conversationGist(addMessage({ id, author: "chef", where: "phone", at: at(-60_000), text: "Hello" }));
    w.gists.s1 = station(-1_000);
    const { second, last, clock } = open(w);
    await second.regarder("widgets");
    w.failing.add("read");
    clock.ms += 61_000;
    await second.regarder("widgets");
    assert.match(last().lecture ?? "", /could not be read from GitHub: the network is down/);
    assert.deepEqual(last().messages.map(({ texte }) => texte), ["Hello"]);
    w.failing.delete("read");
    clock.ms += 61_000;
    await second.regarder("widgets");
    assert.equal(last().lecture, undefined);
  });

  test("during the quota pause nothing is read, the screen says until when, and the faster rate does not go past it", async () => {
    const w = world();
    const id = idAt(-60_000, "ffff");
    w.gists.c1 = conversationGist(addMessage({ id, author: "chef", where: "phone", at: at(-60_000), text: "Waiting" }));
    w.gists.s1 = station(-1_000);
    let pause: number | null = null;
    const { second, last, clock, planned } = open(w, { pause: () => pause });
    await second.regarder("widgets");
    assert.equal(last().attend, true);
    const reads = w.reads.length;
    pause = START + 1_800_000;
    clock.ms += 16_000;
    await second.regarder("widgets");
    assert.equal(w.reads.length, reads);
    assert.equal(last().pause, new Date(pause).toISOString());
    assert.deepEqual(last().messages.map(({ texte }) => texte), ["Waiting"]);
    assert.equal(planned()?.ms, 15_000);
  });

  test("leaving the screen stops its readings", async () => {
    const w = world();
    const { second, planned } = open(w);
    await second.regarder("widgets");
    assert.ok(planned());
    await second.regarder(undefined);
    assert.equal(planned(), undefined);
  });

  test("a project whose repository the phone cannot read says so, and writes nothing", async () => {
    const w = world();
    const { second, last } = open(w);
    await second.regarder("unknown");
    assert.match(last().lecture ?? "", /has not read which repository unknown is/);
    await second.envoyer("unknown", "hello");
    assert.match(last().envoi?.raison ?? "", /has not read which repository unknown is/);
    assert.deepEqual(w.writes, []);
  });
});

describe("a file or a photo sent to the second", () => {
  const PNG = Buffer.from("not really a picture, but bytes").toString("base64");
  const conversationOf = (w: World) => w.gists[Object.keys(w.gists).find((id) => "brigade-conversation.json" in w.gists[id]!.files)!]!;

  test("the message carries the file in the channel, and the sent message shows its thumbnail", async () => {
    const w = world();
    w.gists.c1 = conversationGist();
    const { second, last } = open(w);
    await second.regarder("widgets");
    await second.envoyer("widgets", "What is wrong on this screen?", [{ name: "screen.png", type: "image/png", base64: PNG }, { name: "notes.pdf", type: "application/pdf", base64: PNG }]);
    const files = conversationOf(w).files;
    const message = JSON.parse(files[Object.keys(files).find((name) => /^message-.+\.json$/.test(name))!]!);
    assert.deepEqual(message.files.map(({ name, type, bytes }: { name: string; type: string; bytes: number }) => [name, type, bytes]), [["screen.png", "image/png", 31], ["notes.pdf", "application/pdf", 31]]);
    assert.deepEqual(message.files.map(({ file }: { file: string }) => files[file]), [PNG, PNG]);
    assert.deepEqual(last().messages[0]?.pieces, [{ nom: "screen.png", octets: 31, vignette: `data:image/png;base64,${PNG}` }, { nom: "notes.pdf", octets: 31 }]);
  });

  test("the files read back: a photo as a thumbnail, another file by its name only; a photo GitHub cut is read whole", async () => {
    const w = world();
    const id = idAt(-60_000, "aaaa");
    w.gists.c1 = conversationGist(addMessage({ id, author: "chef", where: "computer", at: at(-60_000), text: "Look", offered: [{ name: "big.jpg", type: "image/jpeg", base64: PNG }, { name: "a.zip", type: "application/zip", base64: PNG }] }));
    w.cut.add(`file-${id}-0.b64`);
    const { second, last } = open(w);
    await second.regarder("widgets");
    assert.deepEqual(last().messages[0]?.pieces, [{ nom: "big.jpg", octets: 31, vignette: `data:image/jpeg;base64,${PNG}` }, { nom: "a.zip", octets: 31 }]);
  });

  test("a file over the limit is refused before anything is written, with the limit in the sentence", async () => {
    const w = world();
    const { second, last } = open(w);
    const tooBig = Buffer.alloc(MAX_ATTACHMENT_BYTES + 3).toString("base64");
    await second.envoyer("widgets", "Here", [{ name: "huge.jpg", type: "image/jpeg", base64: tooBig }]);
    assert.match(last().envoi?.raison ?? "", /the file huge\.jpg is 5242883 bytes, over the limit of 5242880 bytes \(5 MiB\)/);
    assert.deepEqual(w.writes, []);
  });
});
