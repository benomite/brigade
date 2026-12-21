// A ticket the manager gave no usable gesture is asked of it once more, then parked for the supervisor (#5137).
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, turnsUntil } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const NONE = JSON.stringify({ type: "result", result: "none" });
const CALIBRATES = JSON.stringify({ type: "result", result: 'Calibrated.\n```json\n{"actions":[{"calibrate":1,"model":"sonnet","effort":"low"}]}\n```' });

// A manager that answers `first`, then `second` from its second call on.
function kitchenOf(first: string, second: string) {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const dir = root.replaceAll("\\", "/");
  writeFileSync(join(root, "first.json"), `${first}\n`);
  writeFileSync(join(root, "second.json"), `${second}\n`);
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh\ncat >/dev/null\nif [ -e '${dir}/asked' ]; then cat '${dir}/second.json'; else touch '${dir}/asked'; cat '${dir}/first.json'; fi\n`, { mode: 0o755 });
  const fake = fakeGh();
  fake.add("Something vague", []);
  const lines: string[] = [];
  const open = () =>
    openKitchen({ repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: process.env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  return { fake, lines: () => lines.filter((line) => !line.startsWith("network ")), open };
}

test("a second answer that works: the ticket is calibrated, never parked (#5137, 1)", async () => {
  const k = kitchenOf(NONE, CALIBRATES);
  const kitchen = k.open();
  await turnsUntil(() => k.lines().some((line) => line.includes("calibrated")), kitchen.turn);
  // The ticket is then taken, by a cook this test does not need.
  assert.deepEqual(k.lines().slice(0, 4), ["manager called on #1", "#1 asked of the manager once more — it gave no usable gesture", "manager called on #1", "manager: #1 calibrated sonnet/low"]);
  assert.deepEqual(k.fake.issues.get(1)?.labels.filter((label) => label.startsWith("parked")), []);
});

test("a second answer that is not usable either: parked for the supervisor with the reason, never for the chef (#5137, 2)", async () => {
  const k = kitchenOf(NONE, JSON.stringify({ type: "result", result: "I cannot tell." }));
  const kitchen = k.open();
  await turnsUntil(() => k.fake.issues.get(1)?.labels.includes("parked") === true, kitchen.turn);
  assert.deepEqual(k.lines(), ["manager called on #1", "#1 asked of the manager once more — it gave no usable gesture", "manager called on #1", "#1 parked for the supervisor — the manager gave no usable gesture, twice"]);
  assert.equal(k.fake.issues.get(1)?.labels.includes("parked:chef"), false);
  assert.equal(k.fake.issues.get(1)?.comments.at(-1), "Parked for the supervisor: the manager gave no usable gesture for it, twice. Its last words: I cannot tell.");
});

test("a restart between the two answers keeps the count: the second unusable answer parks the ticket for the supervisor (#5137, 3)", async () => {
  const k = kitchenOf(NONE, NONE);
  const before = k.open();
  await turnsUntil(() => k.lines().some((line) => line.startsWith("#1 asked")), before.turn);
  const after = k.open();
  await turnsUntil(() => k.fake.issues.get(1)?.labels.includes("parked") === true, after.turn);
  assert.deepEqual(k.lines(), ["manager called on #1", "#1 asked of the manager once more — it gave no usable gesture", "manager called on #1", "#1 parked for the supervisor — the manager gave no usable gesture, twice"]);
  assert.equal(k.fake.issues.get(1)?.labels.includes("parked:chef"), false);
});

const answer = (actions: unknown[]) => JSON.stringify({ type: "result", result: `Nothing to change.\n\`\`\`json\n${JSON.stringify({ actions })}\n\`\`\`` });

test("a manager answer made only of a comment, twice: the comment is published and the ticket is never counted nor parked (#5428)", async () => {
  const k = kitchenOf(answer([{ comment: 1, body: "Nothing to change here." }]), answer([{ comment: 1, body: "Still nothing." }]));
  const kitchen = k.open();
  await turnsUntil(() => (k.fake.issues.get(1)?.comments.length ?? 0) >= 2, kitchen.turn);
  for (let i = 0; i < 2; i++) await kitchen.turn();
  assert.equal(k.fake.issues.get(1)?.comments[0], "The kitchen's manager: Nothing to change here.");
  assert.equal(k.fake.issues.get(1)?.labels.some((label) => label.startsWith("parked")), false);
  assert.equal(k.lines().some((line) => line.includes("no usable gesture")), false);
});

test("a manager answer with an empty action list, twice: nothing is counted and nothing is parked (#5428)", async () => {
  const k = kitchenOf(answer([]), answer([]));
  const kitchen = k.open();
  await turnsUntil(() => k.lines().filter((line) => line === "manager called on #1").length >= 2, kitchen.turn);
  for (let i = 0; i < 2; i++) await kitchen.turn();
  assert.equal(k.fake.issues.get(1)?.labels.some((label) => label.startsWith("parked")), false);
  assert.equal(k.lines().some((line) => line.includes("no usable gesture")), false);
});

test("a manager that ends with no text twice: the parking comment carries how it ended and its raw output, never \"none\" (#6122)", async () => {
  const k = kitchenOf(JSON.stringify({ type: "error", message: "context overflow" }), JSON.stringify({ type: "error", message: "context overflow" }));
  const kitchen = k.open();
  await turnsUntil(() => k.fake.issues.get(1)?.labels.includes("parked") === true, kitchen.turn);
  const comment = k.fake.issues.get(1)?.comments.at(-1) ?? "";
  assert.match(comment, /Its last words: no text; exit 0/);
  assert.match(comment, /raw output: .*context overflow/);
  assert.doesNotMatch(comment, /last words: none/);
});
