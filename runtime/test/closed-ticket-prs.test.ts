import { test } from "node:test";
import assert from "node:assert/strict";
import { closedTicketPrs } from "../src/repositories/closed-ticket-prs.ts";
import type { PullRequest } from "../src/kitchen/decide.ts";
import { gestures } from "../src/code-host/registry.ts";

const pr = (number: number, issue: number): PullRequest => ({ number, issue, checks: "none", failing: [], conflicting: false, head: "abc" });

function setup(states: Record<number, string>, fail = false) {
  const calls: string[][] = [], logs: string[] = [];
  const gh = async (args: string[]) => {
    calls.push(args);
    if (args[0] === "api") return JSON.stringify({ state: states[Number(args[1]?.split("/").pop())] });
    if (fail) throw new Error("boom");
    return "";
  };
  return { calls, logs, run: closedTicketPrs({ act: gestures(gh, "o/r"), log: (line) => logs.push(line) }) };
}

test("the pull request of a closed ticket is closed and its branch deleted", async () => {
  const { calls, logs, run } = setup({ 7: "closed" });
  await run(new Set([8]), [pr(70, 7)]);
  const close = calls.find((c) => c[0] === "pr") as string[];
  assert.deepEqual(close.slice(0, 6), ["pr", "close", "70", "-R", "o/r", "--delete-branch"]);
  assert.match(close.at(-1) as string, /ticket #7 is closed/);
  assert.match(logs[0] as string, /PR #70 closed/);
});

test("the pull request of an open ticket is left alone, without a read", async () => {
  const { calls, run } = setup({});
  await run(new Set([7]), [pr(70, 7)]);
  assert.deepEqual(calls, []);
});

test("a ticket missing from the open list but read open keeps its pull request", async () => {
  const { calls, run } = setup({ 7: "open" });
  await run(new Set(), [pr(70, 7)]);
  assert.deepEqual(calls.map((c) => c[0]), ["api"]);
});

test("a ticket with a cook running keeps its pull request", async () => {
  const { calls, run } = setup({ 7: "closed" });
  await run(new Set(), [pr(70, 7)], new Set([7]));
  assert.deepEqual(calls, []);
});

test("a close that fails is logged and the next pull request is still handled", async () => {
  const { calls, logs, run } = setup({ 7: "closed", 9: "closed" }, true);
  await run(new Set(), [pr(70, 7), pr(90, 9)]);
  assert.equal(calls.filter((c) => c[0] === "pr").length, 2);
  assert.match(logs[0] as string, /could not be closed — boom/);
});
