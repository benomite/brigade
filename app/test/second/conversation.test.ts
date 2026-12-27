// The computer's second and the channel share one conversation (#6406): a desktop exchange reaches the channel, what the phone or a
// station said reaches the second's context, and a waiting message is answered once. Over an in-memory GitHub; `claude` is never run.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { conversationChannel, type Transport } from "../../../runtime/src/shared/conversation-channel.ts";
import type { Where } from "../../../runtime/src/shared/conversation.ts";
import { COMPUTER, lastAnswerOfTranscript, onPrompt, onStop, readState, writeState } from "../../src/second/conversation.ts";
import { hooksOfConversation } from "../../src/second/hook-of-conversation.ts";
import { settingsOfSecond } from "../../../runtime/src/shared/second/launch.ts";
import { relayOfWaiting } from "../../src/second/relay.ts";

type Entry = { message: { id: string; author: string; where: string; text: string; replyTo?: string }; state: unknown };

function fakeGitHub(): Transport {
  const gists = new Map<string, { createdAt: string; files: Record<string, string>; version: number }>();
  let next = 100;
  return {
    async list() {
      return [...gists].map(([id, g]) => ({ id, createdAt: g.createdAt, fileNames: Object.keys(g.files) }));
    },
    async read(id, etag) {
      const g = gists.get(id);
      if (g === undefined) return null;
      return etag === `v${g.version}` ? { notModified: true } : { files: { ...g.files }, etag: `v${g.version}` };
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
}

let tick = 1_800_000_000_000;
let counter = 0;
// One device of the project on the shared gist. The clock moves on at each call, so a later claim is a later claim.
function device(transport: Transport, where: Where, station?: string) {
  return conversationChannel({ transport, project: "42", where, ...(station === undefined ? {} : { station }), now: () => (tick += 1000), quotaPause: () => false, random: () => `r${String(++counter).padStart(4, "0")}`, sleep: async () => {} });
}

function folder(t: TestContext): string {
  const d = mkdtempSync(join(tmpdir(), "brigade-conversation-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

const line = (value: unknown) => `${JSON.stringify(value)}\n`;
function transcriptOf(t: TestContext, answer: string): string {
  const path = join(folder(t), "transcript.jsonl");
  writeFileSync(
    path,
    line({ type: "user", message: { role: "user", content: "an earlier prompt" } }) +
      line({ type: "assistant", message: { content: [{ type: "text", text: "an earlier answer" }] } }) +
      line({ type: "user", message: { role: "user", content: "the prompt" } }) +
      line({ type: "assistant", message: { content: [{ type: "text", text: "Let me look." }, { type: "tool_use", name: "Bash" }] } }) +
      line({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } }) +
      line({ type: "assistant", message: { content: [{ type: "text", text: answer }] } }),
  );
  return path;
}

test("a desktop exchange reaches the channel: the chef's message and the second's answer, written on the computer", async (t) => {
  const transport = fakeGitHub();
  const state = folder(t);
  const channel = device(transport, "computer", COMPUTER);
  assert.equal(await onPrompt(channel, { prompt: "what is blocked?" }, "demo", undefined, state), "");
  const pending = readState("demo", state).pending;
  assert.ok(pending, "the computer holds the message it published");
  await onStop(channel, { transcript_path: transcriptOf(t, "Nothing is blocked.") }, "demo", state);

  const read = await device(transport, "phone").read();
  const [asked, answered] = read.conversation!.entries as unknown as [Entry, Entry];
  assert.deepEqual([asked.message.author, asked.message.where, asked.message.text], ["chef", "computer", "what is blocked?"]);
  assert.deepEqual(asked.state, { state: "answered", answer: answered.message.id });
  assert.deepEqual([answered.message.author, answered.message.where, answered.message.replyTo, answered.message.text], ["second", "computer", asked.message.id, "Nothing is blocked."]);
  assert.equal(readState("demo", state).pending, undefined, "the turn is over");
});

test("the last answer is read in what claude records: the last text after the last prompt, tool results are not prompts", () => {
  const transcript = line({ type: "user", message: { content: "one" } }) + line({ type: "assistant", message: { content: [{ type: "text", text: "A" }] } }) + line({ type: "user", message: { content: "two" } }) + line({ type: "assistant", message: { content: [{ type: "text", text: "B" }] } }) + line({ type: "user", message: { content: [{ type: "tool_result" }] } }) + line({ type: "assistant", message: { content: [{ type: "text", text: "C" }] } }) + "not json\n";
  assert.equal(lastAnswerOfTranscript(transcript), "C");
});

test("a phone exchange reaches the computer's second's context, once", async (t) => {
  const transport = fakeGitHub();
  const state = folder(t);
  const phone = device(transport, "phone");
  const asked = await phone.post({ text: "did the release go out?" });
  const station = device(transport, "station", "kitchen-1");
  await station.read();
  assert.equal(await station.claim(asked), true);
  await station.answer(asked, { text: "Yes, v1.4 is out." });

  const channel = device(transport, "computer", COMPUTER);
  const output = JSON.parse(await onPrompt(channel, { prompt: "and the tests?" }, "demo", undefined, state)) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
  assert.equal(output.hookSpecificOutput.hookEventName, "UserPromptSubmit");
  const context = output.hookSpecificOutput.additionalContext;
  assert.match(context, /the chef on the phone:\n\s+did the release go out\?/);
  assert.match(context, /the second on the station:\n\s+Yes, v1.4 is out\./);
  assert.doesNotMatch(context, /and the tests/, "what the computer said itself is not repeated");

  // The next turn has nothing new from elsewhere.
  await onStop(channel, { transcript_path: transcriptOf(t, "Green.") }, "demo", state);
  assert.equal(await onPrompt(device(transport, "computer", COMPUTER), { prompt: "thanks" }, "demo", undefined, state), "");
});

test("a message waiting in the channel is answered once: by the computer's second when it is open, else by a station", async (t) => {
  const transport = fakeGitHub();
  const state = folder(t);
  const phone = device(transport, "phone");
  const asked = await phone.post({ text: "status?" });
  const computer = device(transport, "computer", COMPUTER);
  const station = device(transport, "station", "kitchen-1");
  let written: string | undefined;
  let free = false;
  const relay = { channel: computer, free: () => free, write: (text: string) => ((written = text), true), state: { get: () => readState("demo", state), set: (next: Parameters<typeof writeState>[1]) => writeState("demo", next, state) } };

  // The second is busy: the computer takes nothing, so the station answers.
  assert.equal(await relayOfWaiting(relay, new Set()), undefined);
  assert.equal(written, undefined);

  // The second is free: the computer takes the message and writes it into the second.
  free = true;
  assert.equal(await relayOfWaiting(relay, new Set()), asked);
  assert.equal(written, "status?");

  // The station, that read it waiting, loses the claim: it never answers.
  await station.read();
  assert.equal(await station.claim(asked), false);
  await assert.rejects(station.answer(asked, { text: "from the station" }), /not claimed by kitchen-1/);

  // The second's turn publishes the answer, and no other second does.
  assert.equal(await onPrompt(computer, { prompt: "status?" }, "demo", undefined, state), "");
  await onStop(computer, { transcript_path: transcriptOf(t, "All quiet.") }, "demo", state);
  const entries = (await device(transport, "phone").read()).conversation!.entries as unknown as [Entry, Entry];
  assert.equal(entries.length, 2, "the chef message and one answer, not a second one");
  assert.deepEqual(entries[0].state, { state: "answered", answer: entries[1].message.id });
  assert.deepEqual([entries[1].message.where, entries[1].message.text], ["computer", "All quiet."]);
});

test("a message the second is busy for is left to a station", async (t) => {
  const transport = fakeGitHub();
  const state = folder(t);
  const asked = await device(transport, "phone").post({ text: "hello" });
  const computer = device(transport, "computer", COMPUTER);
  const relay = { channel: computer, free: () => false, write: () => true, state: { get: () => readState("demo", state), set: (next: Parameters<typeof writeState>[1]) => writeState("demo", next, state) } };
  assert.equal(await relayOfWaiting(relay, new Set()), undefined);
  const station = device(transport, "station", "kitchen-1");
  await station.read();
  assert.equal(await station.claim(asked), true);
});

test("the second's launch settings carry the conversation hooks, and nothing else of the panel changes", () => {
  const settings = settingsOfSecond(hooksOfConversation({ node: "/usr/bin/node", gh: "gh", cible: { nom: "demo", depot: "acme/demo" } }));
  const commands = (event: string) => settings.hooks?.[event]?.flatMap((hook) => hook.hooks.map((one) => one.command)) ?? [];
  assert.match(commands("UserPromptSubmit")[0] ?? "", /conversation\.ts' 'prompt' 'demo' 'acme\/demo' 'gh'$/);
  assert.match(commands("Stop")[0] ?? "", /conversation\.ts' 'stop' 'demo'/);
});
