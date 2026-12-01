// The kitchen reads each agent's real final answer, never an answer to a background task's notification (#5003).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { finalAnswer } from "../src/final-answer.ts";
import { parseAgentActions, parseVerdict } from "../src/kitchen/agents.ts";
import { listRuns } from "../src/kitchen/runs.ts";
import { askAgain } from "../src/reask.ts";

const SESSION = "s-1";
const ev = (event: object) => JSON.stringify({ session_id: SESSION, ...event });
const say = (text: string) => ev({ type: "assistant", message: { content: [{ type: "text", text }] } });
const use = (name: string, input: object) => ev({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } });
const result = (text: string) => ev({ type: "result", result: text });
const notified = ev({ type: "user", origin: { kind: "task-notification" }, message: { role: "user", content: "<task-notification>a background command stopped</task-notification>" } });
const lines = (...events: string[]) => events.join("\n");
const REACTION = "Rien à faire : cette notification n'a aucun effet sur le travail.";

// What each role's real answer looks like, how the kitchen reads it, and what its reaction must not become.
const ROLES: Array<{ role: string; real: string; read: (text: string) => unknown; expected: unknown }> = [
  { role: "cook", real: "Report: criterion 1 done, tests green.\nDONE: proof", read: (text) => /^DONE:.*$/m.exec(text)?.[0] ?? null, expected: "DONE: proof" },
  { role: "pass", real: "Not enough.\nVERDICT: refuse — the report shows no failing test for criterion 6", read: (text) => parseVerdict(text), expected: { merge: false, reason: "the report shows no failing test for criterion 6" } },
  { role: "manager", real: 'Done.\n```json\n{"actions":[{"park":7,"reason":"needs the chef"}]}\n```', read: (text) => parseAgentActions(text), expected: [{ park: 7, reason: "needs the chef" }] },
  { role: "supervisor", real: 'Seen.\n```json\n{"actions":[{"unpark":9}]}\n```', read: (text) => parseAgentActions(text), expected: [{ unpark: 9 }] },
];

for (const { role, real, read, expected } of ROLES) {
  test(`${role}: the answer to a notification after the final answer never replaces it (the stream of #4960)`, () => {
    const answer = finalAnswer(lines(say("working"), result(real), notified, say(REACTION), result(REACTION)));
    assert.deepEqual([answer.text, answer.unsure], [real, false]);
    assert.deepEqual(read(answer.text), expected);
  });

  test(`${role}: work done after the notification makes its answer the newest one`, () => {
    const newer = real.replace(/refuse/, "merge").replace("needs the chef", "newer").replace("unpark\":9", "unpark\":10").replace("proof", "newer proof");
    for (const work of [use("Edit", { file_path: "a.ts" }), use("Bash", { command: "git commit -m x" })]) {
      assert.equal(finalAnswer(lines(result(real), notified, work, result("The report, after the work."))).text, "The report, after the work.");
    }
    // A new line the kitchen reads counts too, even with no tool.
    assert.equal(finalAnswer(lines(result(real), notified, say(newer), result(newer))).text, newer);
  });

  test(`${role}: a notification before the final answer leaves the final answer`, () => {
    // The notification arrives while the agent still works: one turn, one answer.
    assert.equal(finalAnswer(lines(say("waiting"), notified, say(real), result(real))).text, real);
    // The first turn ended on a wait; the notification turn did the work and wrote the report.
    assert.equal(finalAnswer(lines(result("waiting"), notified, use("Write", { file_path: "r.md" }), result(real))).text, real);
  });

  test(`${role}: a notification turn that only looked, or a turn nothing explains, is not told apart: the agent is asked again`, () => {
    const looked = finalAnswer(lines(result(real), notified, use("Bash", { command: "cat out.txt" }), result(REACTION)));
    assert.deepEqual([looked.unsure, looked.session, looked.text], [true, SESSION, real]);
    const unknown = finalAnswer(lines(result(real), say("more"), result(REACTION)));
    assert.equal(unknown.unsure, true);
  });
}

test("a refusal is never replaced by an older merge, nor the reverse", () => {
  const merge = "VERDICT: merge";
  const refuse = "VERDICT: refuse — criterion 2 has no test, please write one";
  assert.deepEqual(parseVerdict(finalAnswer(lines(result(merge), notified, say(refuse), result(refuse))).text), { merge: false, reason: "criterion 2 has no test, please write one" });
  assert.equal(parseVerdict(finalAnswer(lines(result(refuse), notified, say(REACTION), result(REACTION))).text)?.merge, false);
});

test("a stream with one answer, or none, reads as before", () => {
  assert.deepEqual(finalAnswer(""), { text: "", unsure: false, late: "" });
  assert.equal(finalAnswer(lines("{broken", result("a"), '{"type":"res')).text, "a");
});

const runDir = (stream: string, name = "cook-3") => {
  const base = mkdtempSync(join(tmpdir(), "final-answer-"));
  after(() => rmSync(base, { recursive: true, force: true }));
  const root = join(base, "runs");
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ kind: "cook", issue: 3, pr: null, started: 1, worktree: "/wt" }));
  writeFileSync(join(dir, "end.json"), JSON.stringify({ code: 0, signal: null, erreur: null, masques: 0 }));
  writeFileSync(join(dir, "stream.jsonl"), stream);
  return { root, dir };
};

test("a finished run carries its real answer, and its session when it cannot be told", () => {
  const sure = listRuns(runDir(lines(result("report"), notified, say(REACTION), result(REACTION))).root).finished[0];
  assert.deepEqual([sure?.result, sure?.session], ["report", undefined]);
  const unsure = listRuns(runDir(lines(result("report"), say("more"), result(REACTION))).root).finished[0];
  assert.deepEqual([unsure?.result, unsure?.session], ["report", SESSION]);
});

test("an unclear answer is asked again in the same session, the try is kept, and after two asks the ticket is parked for the supervisor, never the chef", async () => {
  const { root } = runDir(lines(result("report"), say("more"), result(REACTION)));
  const calls: string[] = [];
  const labels: unknown[] = [];
  const comments: unknown[] = [];
  const where = (): Parameters<typeof askAgain>[2] => ({
    runs: root, log: () => {}, act: { labels: async (...args: unknown[]) => void labels.push(args), comment: async (...args: unknown[]) => void comments.push(args) } as never,
    launch: (input, session) => (calls.push(`${session}|${input.slice(0, 23)}`), { command: "true", args: [], input, cwd: root, env: process.env, secrets: {} }),
  });
  const asked = async () => { const run = listRuns(root); return run.finished[0] ?? { ...run.running[0] } as never; };
  await askAgain(await asked(), SESSION, where());
  assert.deepEqual(calls, [`${SESSION}|Reply with your final a`]);
  assert.equal(JSON.parse(readFileSync(join(root, "cook-3", "meta.json"), "utf8")).asked, 1);
  // Nothing was sent back: no try is lost.
  assert.deepEqual(labels, []);
  const exhausted = { ...(await asked()), kind: "cook", issue: 3, pr: null, worktree: "/wt", asked: 2, name: "cook-3", dir: join(root, "cook-3"), started: 1, end: { code: 0, signal: null, erreur: null, masques: 0 }, result: "" } as never;
  await askAgain(exhausted, SESSION, where());
  assert.deepEqual(labels, [[3, ["parked"], ["taken", "in-pass"]]]);
  assert.match(String(comments[0]), /Parked for the supervisor.*Nothing was delivered or refused/);
  assert.equal(calls.length, 1);
  assert.equal(existsSync(join(root, "cook-3")), false);
});
