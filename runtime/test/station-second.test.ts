// The station's second (#6405): a message of the chef posted in the channel is answered from the station, with a stand-in engine (a
// script that reads its input and answers), over a fake GitHub and a real git repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { conversationChannel, type Transport } from "../src/shared/conversation-channel.ts";
import { addMessage, newId, readConversation } from "../src/shared/conversation.ts";
import { gitCli } from "../src/shared/worktree-git.ts";
import { stationSecond, type Options } from "../src/second/station-second.ts";
import type { SecondTurn } from "../src/shared/second/launch.ts";
import { ENV_ENFANT, jusqua, repertoireTemporaire } from "./outils.ts";

// An in-memory GitHub: gists with files, an ETag that changes on each write; it counts the readings it served.
function fakeGitHub() {
  const gists = new Map<string, { createdAt: string; files: Record<string, string>; version: number }>();
  const stats = { reads: 0 };
  let next = 100;
  const transport: Transport = {
    list: async () => [...gists].map(([id, g]) => ({ id, createdAt: g.createdAt, fileNames: Object.keys(g.files) })),
    async read(id, etag) {
      stats.reads++;
      const g = gists.get(id);
      if (g === undefined) return null;
      if (etag === `v${g.version}`) return { notModified: true };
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

// The stand-in engine: it reads its input, lists the files it was given, and answers with what it read. `FAKE_FAIL=1` makes it fail.
const AGENT = `
import { readFileSync } from "node:fs";
let input = "";
process.stdin.on("data", (chunk) => (input += chunk)).on("end", () => {
  if (process.env.FAKE_FAIL === "1") process.exit(3);
  const asked = input.split("The chef's message, to answer now:")[1] ?? "";
  const files = [...asked.matchAll(/file: (\\S+)/g)].map((one) => readFileSync(one[1], "utf8"));
  const text = asked.trim().split("\\n").slice(1).filter((line) => !line.startsWith("  file:")).join(" ");
  console.log(JSON.stringify({ type: "system", session_id: "session-" + process.pid }));
  console.log(JSON.stringify({ type: "result", result: "heard: " + text + (files.length ? " | files: " + files.join(",") : ""), session_id: "session-" + process.pid }));
});
`;

type Launched = { cwd: string; input: string; resume: string | undefined; second: SecondTurn | undefined };
function world(t: TestContext) {
  const root = repertoireTemporaire(t);
  const env = { ...ENV_ENFANT, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8" });
  const origin = join(root, "origin.git");
  mkdirSync(origin);
  git(origin, "init", "--bare", "--initial-branch=main");
  const seed = join(root, "seed");
  mkdirSync(seed);
  git(seed, "init", "--initial-branch=main");
  writeFileSync(join(seed, "README.md"), "the project\n");
  git(seed, "add", ".");
  git(seed, "commit", "-m", "start");
  git(seed, "push", origin, "main");
  const script = join(root, "agent.mjs");
  writeFileSync(script, AGENT);
  const gh = fakeGitHub();
  const clock = { t: 1_800_000_000_000 };
  let failing = false;
  const launched: Launched[] = [];
  // One station: its own clone and state, its own ID.
  function station(name: string, over: Partial<Options> = {}) {
    const clone = join(root, name, "clone");
    mkdirSync(join(root, name), { recursive: true });
    git(root, "clone", "--quiet", origin, clone);
    const state = join(root, name, "state");
    const channel = conversationChannel({ transport: gh.transport, project: "4242", where: "station", station: name, now: () => (clock.t += 1000), quotaPause: () => false, random: () => Math.random().toString(36).slice(2, 10).padEnd(4, "0"), sleep: async () => {} });
    const turn: SecondTurn = { role: "/role.md", settings: { hooks: { SessionStart: [] } } };
    return stationSecond({
      state, clone, base: "main", git: gitCli(env, clone), channel: async () => channel, quotaWait: () => null, log: (line) => { if (process.env.SECOND_DEBUG) console.log(line); }, turn,
      launch: (_kind, cwd, _write, _calibration, input, _brigade, resume, second) => {
        launched.push({ cwd, input, resume, second });
        return { command: process.execPath, args: [script], input, cwd, env: { ...env, FAKE_FAIL: failing ? "1" : "0" }, secrets: {} };
      },
      ...over,
    });
  }
  const chef = (where: "phone" | "computer" = "phone") => conversationChannel({ transport: gh.transport, project: "4242", where, now: () => (clock.t += 1000), quotaPause: () => false, random: () => Math.random().toString(36).slice(2, 10).padEnd(4, "0"), sleep: async () => {} });
  const conversation = () => readConversation(gh.gists.values().next().value!.files)!;
  const state = (message: string) => conversation().entries.find((one) => one.message.id === message)?.state ?? null;
  // The station turns until the message has its result (the agent runs in its own process).
  async function until(second: ReturnType<typeof station>, message: string) {
    await jusqua(async () => { if (second.state().current === undefined) clock.t += 70_000; await second.turn(); const result = state(message); return result !== null && result.state !== "waiting"; }, 2000);
  }
  return { root, gh, clock, launched, station, chef, conversation, state, until, fail: (on: boolean) => { failing = on; } };
}

test("a message posted in the channel is answered from the station, in a copy of the project, with the role and the hooks", async (t) => {
  const w = world(t);
  const message = await w.chef().post({ text: "what is this project?" });
  const second = w.station("alpha");
  await w.until(second, message);
  const state = w.state(message);
  assert.equal(state?.state, "answered");
  const entries = w.conversation().entries;
  const answer = entries.find((one) => one.message.author === "second")!;
  assert.equal(answer.message.text, "heard: what is this project?");
  assert.equal(answer.message.where, "station");
  assert.equal(answer.message.replyTo, message);
  // The turn ran in its own copy of the base branch, read-only, with the role and hooks given by the station.
  assert.equal(w.launched.length, 1);
  assert.match(w.launched[0]!.cwd, /second[\\/]copy$/);
  assert.equal(readFileSync(join(w.launched[0]!.cwd, "README.md"), "utf8"), "the project\n");
  assert.equal(w.launched[0]!.second?.role, "/role.md");
});

test("the station's second continues its own conversation and is told what was said since its last turn, on the computer too", async (t) => {
  const w = world(t);
  const second = w.station("alpha");
  const first = await w.chef().post({ text: "first question" });
  await w.until(second, first);
  // The second answered once on the computer, and the chef said something there.
  const said = newId(w.clock.t + 1, "comp");
  const computer = addMessage({ id: said, author: "second", where: "computer", at: new Date(w.clock.t += 1000).toISOString(), text: "an answer given on the computer" });
  Object.assign(w.gh.gists.values().next().value!.files, computer);
  const next = await w.chef("computer").post({ text: "second question" });
  await w.until(second, next);
  assert.equal(w.launched.length, 2);
  const turn = w.launched[1]!;
  assert.match(turn.resume ?? "", /^session-\d+$/, "the second continues the session of its last turn");
  assert.match(turn.input, /an answer given on the computer/);
  assert.match(turn.input, /second question/);
  assert.doesNotMatch(turn.input, /first question/, "what its own session already holds is not told again");
  assert.equal(w.launched[0]!.resume, undefined);
});

test("a file or a photo attached to a message reaches the second as a file of its turn", async (t) => {
  const w = world(t);
  const message = await w.chef().post({ text: "look at this", offered: [{ name: "../notes.txt", type: "text/plain", base64: Buffer.from("secret plans").toString("base64") }] });
  await w.until(w.station("alpha"), message);
  assert.equal(w.state(message)?.state, "answered");
  const answer = w.conversation().entries.find((one) => one.message.author === "second")!;
  assert.match(answer.message.text, /files: secret plans/);
  // The name the sender gave never leaves the message's own folder.
  assert.match(w.launched[0]!.input, /file: \.brigade-second\/[^/\s]+\/0-\.\._notes\.txt|file: \.brigade-second\/[^/\s]+\/0-_notes\.txt/);
  assert.ok(existsSync(join(w.launched[0]!.cwd, ".brigade-second")));
});

test("a turn that fails writes failed with a reason in one sentence, and the message is not tried again", async (t) => {
  const w = world(t);
  w.fail(true);
  const message = await w.chef().post({ text: "this will fail" });
  const second = w.station("alpha");
  await w.until(second, message);
  const state = w.state(message);
  assert.equal(state?.state, "failed");
  assert.equal(state?.state === "failed" && state.reason, "the second's turn ended with the exit code 3");
  // Turns go on: the message has its result, and nothing is launched for it again.
  for (let i = 0; i < 3; i++) { w.clock.t += 70_000; await second.turn(); }
  assert.equal(w.launched.length, 1);
  // A message the station claimed and could not start is failed once, not tried in a loop either.
  const broken = w.station("bravo", { launch: () => { throw new Error("no engine can start"); } });
  const other = await w.chef().post({ text: "no engine" });
  for (let i = 0; i < 3; i++) { w.clock.t += 70_000; await broken.turn(); }
  const result = w.state(other);
  assert.equal(result?.state === "failed" && result.reason, "the second's turn could not start: no engine can start");
});

test("with two stations of the same project, a message is answered once", async (t) => {
  const w = world(t);
  const message = await w.chef().post({ text: "who answers?" });
  const alpha = w.station("alpha"), bravo = w.station("bravo");
  await jusqua(async () => { if (alpha.state().current === undefined && bravo.state().current === undefined) w.clock.t += 70_000; await Promise.all([alpha.turn(), bravo.turn()]); const state = w.state(message); return state !== null && state.state !== "waiting"; }, 2000);
  for (let i = 0; i < 3; i++) { w.clock.t += 70_000; await Promise.all([alpha.turn(), bravo.turn()]); }
  assert.equal(w.launched.length, 1);
  assert.equal(w.conversation().entries.filter((one) => one.message.author === "second").length, 1);
});

test("nothing is read from the channel during a quota pause", async (t) => {
  const w = world(t);
  const message = await w.chef().post({ text: "wait for the quota" });
  let paused = true;
  const channel = conversationChannel({ transport: w.gh.transport, project: "4242", where: "station", station: "alpha", now: () => (w.clock.t += 70_000), quotaPause: () => paused, random: () => "abcd", sleep: async () => {} });
  const second = w.station("alpha", { channel: async () => channel, quotaWait: () => (paused ? Date.now() + 3600_000 : null) });
  const before = w.gh.stats.reads;
  await second.turn();
  assert.equal(w.gh.stats.reads, before);
  assert.equal(w.state(message)?.state, "waiting");
  paused = false;
  await w.until(second, message);
  assert.equal(w.state(message)?.state, "answered");
});
