// The hidden scenarios of a ticket (#6736): written by their own agent when the ticket is taken, held back from the cook, waited for by the pass, gone when the ticket closes.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/shared/index.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { AGENT, fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";
import { scenarioKeeper } from "../../src/scenario-writer/keeper.ts";
import { LABELS } from "../../src/shared/index.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const SENTINEL = "SCENARIO-SENTINEL-6736";
const WRITER = `  *"rédacteur de scénarios"*) while [ -n "$SCENARIO_GATE" ] && [ ! -f "$SCENARIO_GATE" ]; do sleep 0.05; done; [ -n "$SCENARIO_REPLY" ] || exit 1; printf '%s\\n' "{\\"type\\":\\"result\\",\\"result\\":\\"$SCENARIO_REPLY\\"}" ;;\n  *"Tu es le **pass**"*"scénarios cachés"*) printf '%s\\n' '{"type":"result","result":"fine\\nSCENARIO 1: held\\nVERDICT: merge"}' ;;\n`;
const REPLY = `## ${SENTINEL}\\nCritère : a\\nSituation : b\\nAttendu : c`;

const COOK_DONE = `  *"Tu es un **cook**"*) echo '{"type":"result","result":"DONE: the feature is already there, see README"}' ;;\n`;

function world(writer: { reply?: string; gated?: boolean; cookDone?: boolean } = { reply: REPLY }) {
  const { root, clone, agent } = origin();
  writeFileSync(agent, AGENT.replace('case "$input" in\n', `case "$input" in\n${writer.cookDone === true ? COOK_DONE : ""}${WRITER}`), { mode: 0o755 });
  const gate = join(root, "scenario-gate"), fake = fakeGh(), lines: string[] = [], launched: Array<{ kind: Kind; input: string }> = [];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k", SCENARIO_REPLY: writer.reply ?? "", ...(writer.gated === true ? { SCENARIO_GATE: gate } : {}) };
  let offset = 0;
  const kitchen = openKitchen({
    scenarios: true, repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push({ kind, input }), { command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => Date.now() + offset, log: (line) => lines.push(line),
  });
  const file = (n: number) => join(root, "state", "scenarios", `${n}.md`);
  return { root, fake, lines, launched, kitchen, file, gate, later: (ms: number) => void (offset += ms) };
}

const writers = (launched: Array<{ kind: Kind; input: string }>) => launched.filter((launch) => launch.kind === "scenarios");
const passes = (launched: Array<{ kind: Kind; input: string }>) => launched.filter((launch) => launch.kind === "pass");

const filesUnder = (folder: string): string[] => readdirSync(folder).flatMap((name) => (name === ".git" ? [] : statSync(join(folder, name)).isDirectory() ? filesUnder(join(folder, name)) : [join(folder, name)]));

test("taking a ticket writes its scenarios in the kitchen state, and nothing of them reaches the cook's prompt, its worktree, a comment or the PR; closing the ticket removes them", async () => {
  const w = world(), issue = w.fake.add("Add a feature", ["fire"], "Acceptance criteria:\n- it adds a feature");
  await turnsUntil(() => existsSync(w.file(issue)), w.kitchen.turn, 20);
  assert.match(readFileSync(w.file(issue), "utf8"), new RegExp(`^## ${SENTINEL}\\nCritère : a\\nSituation : b\\nAttendu : c\\n$`), w.lines.join("\n"));
  const writer = writers(w.launched)[0];
  assert.match(writer?.input ?? "", /it adds a feature/);
  await turnsUntil(() => w.fake.issues.get(issue)?.closed === true, w.kitchen.turn, 20);
  assert.equal(writers(w.launched).length, 1);
  for (const launch of w.launched.filter((one) => one.kind === "cook")) assert.ok(!launch.input.includes(SENTINEL), launch.kind);
  assert.ok(![...w.fake.issues.values()].some((one) => one.comments.some((comment) => comment.includes(SENTINEL))));
  assert.ok(!w.fake.prs.some((pr) => (pr.body ?? "").includes(SENTINEL)));
  const worktree = join(w.root, "wt");
  if (existsSync(worktree)) assert.deepEqual(filesUnder(worktree).filter((path) => readFileSync(path, "utf8").includes(SENTINEL)), []);
  await w.kitchen.turn();
  assert.equal(existsSync(w.file(issue)), false, "the scenarios of a closed ticket are removed");
  assert.equal(existsSync(join(w.root, "state", "scenarios", `${issue}.source`)), false);
});

test("the pass of a ticket waits for its scenarios writer, and judges without scenarios once the writer timed out, the log saying so", async () => {
  const w = world({ reply: REPLY, gated: true }), issue = w.fake.add("Add a feature", ["fire"]);
  await turnsUntil(() => w.fake.prs.length > 0, w.kitchen.turn, 20);
  for (let i = 0; i < 3; i++) await w.kitchen.turn();
  assert.equal(passes(w.launched).length, 0, w.lines.join("\n"));
  assert.equal(writers(w.launched).length, 1, w.lines.join("\n"));
  w.later(21 * 60_000);
  await turnsUntil(() => passes(w.launched).length > 0, w.kitchen.turn, 20);
  assert.ok(w.lines.some((line) => line.startsWith(`#${issue} its scenarios writer timed out after 20 min: the pass judges without scenarios`)), w.lines.join("\n"));
  writeFileSync(w.gate, "");
});

test("a writer that fails, or writes no scenario, never blocks the ticket: the pass runs, and the log names why", async () => {
  for (const [reply, why] of [[undefined, "its scenarios writer failed (exit code 1)"], ["nothing to say", "its scenarios writer wrote no scenario"]] as const) {
    const w = world({ reply }), issue = w.fake.add("Add a feature", ["fire"]);
    await turnsUntil(() => w.fake.issues.get(issue)?.closed === true, w.kitchen.turn, 20);
    assert.ok(w.lines.some((line) => line.startsWith(`#${issue} ${why}: the pass judges without scenarios`)), w.lines.join("\n"));
    assert.equal(passes(w.launched).length, 1);
    assert.equal(existsSync(w.file(issue)), false);
  }
});

test("the scenarios are written again when the ticket's body changes, before the pass judges", async () => {
  const w = world({ reply: REPLY, gated: true }), issue = w.fake.add("Add a feature", ["fire"], "first body");
  await turnsUntil(() => writers(w.launched).length === 1, w.kitchen.turn, 20);
  (w.fake.issues.get(issue) as { body: string }).body = "second body";
  writeFileSync(w.gate, "");
  await turnsUntil(() => writers(w.launched).length === 2, w.kitchen.turn, 20);
  assert.match(writers(w.launched)[1]?.input ?? "", /second body/);
  assert.equal(passes(w.launched).length, 0, w.lines.join("\n"));
  await turnsUntil(() => w.fake.issues.get(issue)?.closed === true, w.kitchen.turn, 20);
  assert.equal(writers(w.launched).length, 2);
});

test("a writer stuck for 20 minutes is stopped and never keeps the writer of another ticket from starting; each ticket's pass waits only for its own writer", async () => {
  const w = world({ reply: REPLY, gated: true }), first = w.fake.add("First", ["fire"]);
  await turnsUntil(() => writers(w.launched).length === 1, w.kitchen.turn, 20);
  const second = w.fake.add("Second", ["fire"]);
  await turnsUntil(() => writers(w.launched).length === 2, w.kitchen.turn, 20);
  assert.equal(writers(w.launched)[1]?.input.includes("Second"), true);
  for (let i = 0; i < 3; i++) await w.kitchen.turn();
  assert.equal(passes(w.launched).length, 0, w.lines.join("\n"));
  w.later(21 * 60_000);
  await turnsUntil(() => passes(w.launched).length === 2, w.kitchen.turn, 40);
  for (const ticket of [first, second]) assert.ok(w.lines.some((line) => line.startsWith(`#${ticket} its scenarios writer timed out after 20 min: the pass judges without scenarios`)), w.lines.join("\n"));
  assert.equal(existsSync(w.file(first)) || existsSync(w.file(second)), false);
  writeFileSync(w.gate, "");
});

test("a writer that timed out never keeps the next writer of its ticket from writing its file when the body changed", async () => {
  const { root } = origin(), gate = join(root, "keeper-gate"), script = join(root, "keeper-writer.sh"), state = join(root, "keeper-state"), lines: string[] = [];
  writeFileSync(script, `#!/bin/sh\nwhile [ ! -f "${gate}" ]; do sleep 0.05; done\nprintf '%s\\n' '{"type":"result","result":"## ${SENTINEL}\\nCritère : a"}'\n`, { mode: 0o755 });
  let offset = 0;
  const keeper = scenarioKeeper({ state, now: () => Date.now() + offset, log: (line) => lines.push(line), launch: async () => ({ command: script, args: [], input: "", cwd: root, env: process.env, secrets: {} }) });
  const ticket = (digest: string) => [{ number: 7, labels: [LABELS.taken], trusted: true, bodyDigest: digest }];
  await keeper.turn(ticket("first"));
  offset = 21 * 60_000;
  await keeper.turn(ticket("first"));
  offset = 0;
  writeFileSync(gate, "");
  await turnsUntil(() => existsSync(join(state, "scenarios", "7.md")), async () => void (await keeper.turn(ticket("second"))), 20).catch((error: Error) => assert.fail(`${error.message}\n${lines.join("\n")}`));
  assert.match(readFileSync(join(state, "scenarios", "7.md"), "utf8"), new RegExp(`^## ${SENTINEL}`));
  assert.equal(lines.filter((line) => line.includes("timed out")).length, 1, lines.join("\n"));
});

test("a cook's DONE proof waits for the ticket's writer, and the pass then judges on the scenarios its prompt carried, never refused for lines of scenarios it was not given", async () => {
  const w = world({ reply: REPLY, gated: true, cookDone: true }), issue = w.fake.add("Add a feature", ["fire"]);
  await turnsUntil(() => w.launched.some((launch) => launch.kind === "cook"), w.kitchen.turn, 20);
  for (let i = 0; i < 6; i++) await w.kitchen.turn();
  assert.equal(passes(w.launched).length, 0, w.lines.join("\n"));
  writeFileSync(w.gate, "");
  await turnsUntil(() => w.fake.issues.get(issue)?.closed === true, w.kitchen.turn, 20);
  assert.match(passes(w.launched)[0]?.input ?? "", new RegExp(SENTINEL));
  assert.ok(!(w.fake.issues.get(issue)?.comments ?? []).some((comment) => comment.includes("leaves out the line of scenario")));
});
