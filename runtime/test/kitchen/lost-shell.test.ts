// A pass whose shell Claude Code lost (#5156): its answer is not used, the review runs again without a try, and the third
// such review in a row parks the ticket for the supervisor. `pass-5112-lost-shell.jsonl` is the pass of #5112 on
// 1 December, as its transcript recorded it (each text cut at 300 characters): two commands ran, then Claude Code refused
// every one ("task output swap refused (tasks dir moved or linked)"), and the pass still answered `VERDICT: merge`.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { parseVerdict } from "../../src/final-answer.ts";
import { lostShells, shellLost } from "../../src/lost-shell.ts";
import { fakeGh, origin, sh, turnsUntil } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const RECORDED = join(import.meta.dirname, "pass-5112-lost-shell.jsonl");
const bash = (id: string, command: string) => JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } });
const result = (id: string, content: string, error = false) => JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, is_error: error }] } });
const MERGE = JSON.stringify({ type: "result", result: "Read the diff.\nVERDICT: merge" });
const SWAP = "task output swap refused (tasks dir moved or linked): /tmp/claude-1001/p/s/tasks/b1.output. To recover: restart Claude Code";
// One command refused for another reason, among commands that ran: the pass judged with its shell.
const OTHER_REFUSAL = [bash("t1", "git diff"), result("t1", "diff --git a/x b/x"), bash("t2", "cat /etc/shadow"), result("t2", "Exit code 1\ncat: /etc/shadow: Permission denied", true), bash("t3", "npm test"), result("t3", "ok"), MERGE];

function streamOf(lines: string[]): string {
  const file = join(mkdtempSync(join(tmpdir(), "lost-shell-")), "stream.jsonl");
  writeFileSync(file, `${lines.join("\n")}\n`);
  return file;
}

test("the recorded pass of #5112 lost its shell, and still answered VERDICT: merge (#5156, 3)", () => {
  assert.equal(shellLost(RECORDED), true);
  const last = JSON.parse(readFileSync(RECORDED, "utf8").trim().split("\n").at(-1) as string) as { result: string };
  assert.equal(parseVerdict(last.result)?.merge, true);
});

test("a command refused for another reason, a refusal the shell came back from, or no command at all: the shell is not lost (#5156, 3)", () => {
  assert.equal(shellLost(streamOf(OTHER_REFUSAL)), false);
  assert.equal(shellLost(streamOf([...OTHER_REFUSAL.slice(0, 4), MERGE])), false);
  assert.equal(shellLost(streamOf([bash("t1", "ls"), result("t1", SWAP, true), bash("t2", "ls"), result("t2", "README"), MERGE])), false);
  assert.equal(shellLost(streamOf([MERGE])), false);
  // The same refusal of a tool that is not Bash is not the shell's.
  assert.equal(shellLost(streamOf([JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "r1", name: "Read", input: {} }] } }), result("r1", SWAP, true), MERGE])), false);
  assert.equal(shellLost(streamOf([bash("t1", "ls"), result("t1", "README"), bash("t2", "ls"), result("t2", SWAP, true), MERGE])), true);
});

test("only reviews in a row count: a pass that ran its commands starts the count again, and a restart keeps it (#5156, 2)", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "lost-shell-")), "lost-shell.json");
  const said: string[] = [], labels: string[][] = [];
  const act = { labels: async (_n: number, add: string[]) => void labels.push(add), comment: async () => "" };
  const ticket = { number: 1, labels: ["in-pass"] } as unknown as Parameters<ReturnType<typeof lostShells>["lost"]>[0];
  const open = () => lostShells({ file, act, log: (line) => said.push(line.slice(-5)) });
  await open().lost(ticket);
  await open().lost(ticket);
  open().ran(1);
  await open().lost(ticket);
  await open().lost(ticket);
  assert.deepEqual([said, labels], [["(1/3)", "(2/3)", "(1/3)", "(2/3)"], []]);
  await open().lost(ticket);
  assert.deepEqual(labels, [["parked"]]);
});

// A ticket in the pass, its branch on the origin; each pass answers `pass` (a file of stream lines).
function kitchenOf(pass: string) {
  const { root, clone, seed } = origin();
  writeFileSync(join(seed, "feature.txt"), "work");
  sh(seed, "add", "feature.txt");
  sh(seed, "-c", "user.email=c@k", "-c", "user.name=cook", "commit", "-qm", "#1 — work");
  sh(seed, "push", "-q", "origin", "HEAD:cook/1-github");
  const agent = join(root, "lost-agent.sh");
  writeFileSync(agent, `#!/bin/sh\ncat >/dev/null\ncat '${pass.replaceAll("\\", "/")}'\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Do it", ["fire", "in-pass"]);
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, body: "Closes #1\nDone." });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, secrets: {}, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { fake, ticket: fake.issues.get(issue) as NonNullable<ReturnType<typeof fake.issues.get>>, lines, kitchen };
}

test("a pass that could run no command: its merge is not used, the review runs again with no try, and the third in a row parks the ticket for the supervisor (#5156, 2)", async () => {
  const k = kitchenOf(RECORDED);
  await turnsUntil(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  const said = k.lines.filter((line) => line.startsWith("#1 reviewed again") || line.startsWith("#1 parked"));
  assert.deepEqual(said, [
    "#1 reviewed again, no try counted — Claude Code refused every command of the pass (1/3)",
    "#1 reviewed again, no try counted — Claude Code refused every command of the pass (2/3)",
    "#1 parked for the supervisor — 3 passes in a row could run no command",
  ], k.lines.join("\n"));
  assert.equal(k.fake.prs[0]?.merged, false);
  assert.deepEqual(k.ticket.labels.filter((label) => label.startsWith("try:") || label === "parked:chef" || label === "in-pass"), []);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: Claude Code refused every command of the pass 3 reviews in a row/);
});

test("a pass with one command refused for another reason: its VERDICT: merge is used (#5156, 3)", async () => {
  const k = kitchenOf(streamOf(OTHER_REFUSAL));
  await turnsUntil(() => k.fake.prs[0]?.merged === true, k.kitchen.turn, 20);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  assert.ok(!k.lines.some((line) => line.includes("reviewed again")), k.lines.join("\n"));
});

// A ticket for a cook; each cook answers `stream` (a file of stream lines) and leaves a commit.
function kitchenOfCook(stream: string) {
  const { root, clone } = origin();
  const agent = join(root, "lost-cook.sh");
  writeFileSync(agent, `#!/bin/sh\ncat >/dev/null\ngit checkout -q -b cook/1-github 2>/dev/null\necho work > feature.txt\ngit add feature.txt\ngit -c user.email=c@k -c user.name=cook commit -qm "#1 — work"\ncat '${stream.replaceAll("\\", "/")}'\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Do it", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let cooks = 0;
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "cook") cooks += 1; return { command: agent, args: [], input, cwd, env, secrets: {} }; },
    places: () => 2, secrets: {}, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { fake, ticket: fake.issues.get(issue) as NonNullable<ReturnType<typeof fake.issues.get>>, lines, kitchen, cooks: () => cooks };
}

test("a cook that could run no command: its work is not delivered, a new cook takes the ticket with no try, and the third in a row parks it for the supervisor (#5563)", async () => {
  const lost = streamOf([bash("t1", "npm test"), result("t1", SWAP, true), bash("t2", "git commit"), result("t2", SWAP, true), JSON.stringify({ type: "result", result: "STUCK: Bash is unusable on my station" })]);
  const k = kitchenOfCook(lost);
  await turnsUntil(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  const said = k.lines.filter((line) => line.startsWith("#1 sent to a cook again") || line.startsWith("#1 parked"));
  assert.deepEqual(said, [
    "#1 sent to a cook again, no try counted — Claude Code refused every command of its cook (1/3)",
    "#1 sent to a cook again, no try counted — Claude Code refused every command of its cook (2/3)",
    "#1 parked for the supervisor — 3 cooks in a row could run no command",
  ], k.lines.join("\n"));
  assert.equal(k.cooks(), 3);
  assert.deepEqual(k.ticket.labels.filter((label) => label.startsWith("try:") || label === "taken" || label === "in-pass" || label === "parked:chef"), []);
  assert.ok(!k.ticket.comments.some((body) => body.startsWith("Parked for the supervisor by its cook")), "the cook's own STUCK is not used");
});

test("a cook whose shell came back after a refusal is delivered as before (#5563)", async () => {
  const ran = streamOf([bash("t1", "npm test"), result("t1", SWAP, true), bash("t2", "ls"), result("t2", "ok"), JSON.stringify({ type: "result", result: "Done." })]);
  const k = kitchenOfCook(ran);
  await turnsUntil(() => k.lines.some((line) => line.startsWith("#1 delivered") || line.startsWith("#1 sent back")), k.kitchen.turn, 20);
  assert.ok(!k.lines.some((line) => line.includes("sent to a cook again")), k.lines.join("\n"));
});
