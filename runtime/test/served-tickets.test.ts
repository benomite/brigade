import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { servedTickets } from "../src/repositories/served-tickets.ts";
import type { Issue, PullRequest } from "../src/kitchen/decide.ts";
import { gestures } from "../src/code-host/registry.ts";

const open = (...numbers: number[]) => numbers.map((number): Issue => ({ number, title: "", labels: ["fire"], trusted: true, dependsOn: [] }));
const pr = (number: number, issue: number): PullRequest => ({ number, issue, checks: "none", failing: [], conflicting: false, head: "abc" });

function setup(states: Record<number, string>, fail = false, bodies: Record<number, string> = {}, state = mkdtempSync(join(tmpdir(), "served-"))) {
  const calls: string[][] = [], logs: string[] = [], said: string[] = [];
  const gh = async (args: string[], input?: string) => {
    calls.push(args);
    if (args[0] === "issue" && args[1] === "close") states[Number(args[2])] = "closed";
    if (input !== undefined) said.push(input);
    if (args[0] === "api") return JSON.stringify({ state: states[Number(args[1]?.split("/").pop())] });
    if (args[0] === "issue") return "";
    if (args[0] === "pr" && args[1] === "view") return JSON.stringify({ body: bodies[Number(args[2])] ?? `Closes #${args[2]}` });
    if (fail) throw new Error("boom");
    return "";
  };
  return { calls, logs, said, state, served: servedTickets({ state, act: gestures(gh, "o/r"), log: (line) => logs.push(line) }) };
}
const closes = (calls: string[][]) => calls.filter((c) => c[0] === "pr" && c[1] === "close");

test("the pull request of a closed ticket is closed and its branch deleted", async () => {
  const { calls, logs, served } = setup({ 7: "closed" });
  await served.sweep(open(8), [pr(70, 7)], new Set());
  const close = closes(calls)[0] as string[];
  assert.deepEqual(close.slice(0, 6), ["pr", "close", "70", "-R", "o/r", "--delete-branch"]);
  assert.match(close.at(-1) as string, /ticket #7 is closed/);
  assert.match(logs[0] as string, /PR #70 closed/);
});

test("the pull request of an open ticket no delivery served is left alone, without a read", async () => {
  const { calls, served } = setup({});
  await served.sweep(open(7), [pr(70, 7)], new Set());
  assert.deepEqual(calls, []);
});

test("a ticket missing from the open list but read open keeps its pull request", async () => {
  const { calls, served } = setup({ 7: "open" });
  await served.sweep([], [pr(70, 7)], new Set());
  assert.deepEqual(calls.map((c) => c[0]), ["api"]);
});

test("a ticket with a cook running keeps its pull request", async () => {
  const { calls, served } = setup({ 7: "closed" });
  await served.sweep([], [pr(70, 7)], new Set([7]));
  assert.deepEqual(calls, []);
});

test("a close that fails is logged and the next pull request is still handled", async () => {
  const { calls, logs, served } = setup({ 7: "closed", 9: "closed" }, true);
  await served.sweep([], [pr(70, 7), pr(90, 9)], new Set());
  assert.equal(closes(calls).length, 2);
  assert.match(logs[0] as string, /could not be closed — boom/);
});

test("once a delivery of a ticket is merged, its other open delivery is closed unmerged, with one line naming the one that served it (#6578)", async () => {
  const { calls, served } = setup({});
  await served.merged(7, 70);
  await served.sweep(open(7, 8), [pr(71, 7), pr(80, 8)], new Set());
  assert.deepEqual(closes(calls).map((c) => [c[2], c.at(-1)]), [["71", "Closed by the kitchen: ticket #7 is already served by https://github.com/o/r/pull/70, so this delivery is not merged."]]);
  assert.deepEqual([...served.tickets()], [7]);
});

test("the merge of another delivery of a served ticket is refused: it is closed instead; the served delivery itself is not (#6578)", async () => {
  const { calls, served } = setup({});
  await served.merged(7, 70);
  assert.deepEqual([await served.closedAsDuplicate(7, 70), await served.closedAsDuplicate(8, 80), await served.closedAsDuplicate(7, 71)], [false, false, true]);
  assert.deepEqual(closes(calls).map((c) => c[2]), ["71"]);
});

test("a partial delivery (Part of) serves nothing: the ticket goes on being cooked (#6578)", async () => {
  const { served } = setup({}, false, { 70: "Part of #7\n\nthe rest is for later" });
  await served.merged(7, 70);
  assert.deepEqual([...served.tickets()], []);
});

test("a served ticket is remembered across a restart, and forgotten once closed: reopened, it is a new request (#6578)", async () => {
  const first = setup({});
  await first.served.merged(7, 70);
  const restarted = setup({}, false, {}, first.state);
  assert.deepEqual([...restarted.served.tickets()], [7]);
  await restarted.served.sweep([], [], new Set());
  assert.deepEqual([...setup({}, false, {}, first.state).served.tickets()], []);
});

test("a served ticket its code host has not closed by the next turn is closed by the kitchen, with its delivery's link; never in the turn of the merge (#6578)", async () => {
  const { calls, said, served } = setup({});
  await served.merged(7, 70);
  await served.sweep(open(7), [], new Set());
  assert.deepEqual(calls.filter((c) => c[0] === "issue"), []);
  await served.sweep(open(7), [], new Set());
  const closing = calls.find((c) => c[0] === "issue" && c[1] === "close") as string[];
  assert.deepEqual([closing[2], closing[closing.indexOf("--reason") + 1], said], ["7", "completed", ["Delivered: merged in https://github.com/o/r/pull/70."]]);
});
