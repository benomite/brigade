import { test } from "node:test";
import assert from "node:assert/strict";
import { mergedTicketSweep } from "../src/merged-ticket-sweep.ts";
import type { Issue, PullRequest } from "../src/kitchen/decide.ts";

const issue = (number: number, extra: Partial<Issue> = {}) => ({ number, labels: ["in-pass"], ...extra }) as Issue;
function setup(merged: Record<string, Array<{ number: number; branch: string; merged: string | null }>>, body: string | Record<number, string> = "report") {
  const closed: Array<[number, string, string | undefined]> = [], labels: Array<[number, string[], string[]]> = [], logs: string[] = [];
  const act = {
    mergedPrs: async (base: string) => (merged[base] ?? []).map((pr) => ({ ...pr, opened: "2026-12-19T10:00:00Z" })),
    prBody: async (n: number) => (typeof body === "string" ? body : body[n] ?? "report"), link: async (n: number) => `https://x/pull/${n}`,
    close: async (n: number, text: string, reason?: string) => void closed.push([n, text, reason]),
    labels: async (n: number, add: string[], remove: string[] = []) => void labels.push([n, add, remove]),
  };
  return { closed, labels, logs, run: mergedTicketSweep({ act, base: "main", log: (line) => logs.push(line) }) };
}

test("an in-pass ticket whose PR is merged is closed and loses in-pass, with no closing keyword in the PR", async () => {
  const { closed, labels, run } = setup({ main: [{ number: 70, branch: "cook/7-github", merged: "2026-12-19T17:58:08Z" }] }, "no keyword here");
  await run([issue(7)], []);
  assert.deepEqual(closed, [[7, "Delivered: merged in https://x/pull/70.", "completed"]]);
  assert.deepEqual(labels, [[7, [], ["in-pass", "approved", "taken"]]]);
});

test("a taken fire ticket whose PR is merged is closed and loses taken and its try label, with no closing keyword", async () => {
  const { closed, labels, run } = setup({ main: [{ number: 70, branch: "cook/7-github", merged: "2026-12-19T22:51:00Z" }] }, "no keyword here");
  await run([issue(7, { labels: ["fire", "taken", "try:2"] })], []);
  assert.equal(closed[0]?.[0], 7);
  assert.deepEqual(labels, [[7, [], ["in-pass", "approved", "taken", "try:2"]]]);
});

test("a child of an epic is looked for on the epic's branch", async () => {
  const { closed, run } = setup({ "epic/3": [{ number: 71, branch: "cook/8-github", merged: "2026-12-19T17:58:08Z" }] });
  await run([issue(8, { epic: 3 })], []);
  assert.equal(closed[0]?.[0], 8);
});

test("an open PR, a running agent, a PR closed unmerged, or a partial delivery keeps the ticket open", async () => {
  const closedUnmerged = setup({ main: [{ number: 70, branch: "cook/7-github", merged: null }] });
  await closedUnmerged.run([issue(7)], []);
  const open = setup({ main: [{ number: 70, branch: "cook/7-github", merged: "x" }] });
  await open.run([issue(7)], [{ number: 70, issue: 7 } as PullRequest]);
  const busy = setup({ main: [{ number: 70, branch: "cook/7-github", merged: "x" }] });
  await busy.run([issue(7)], [], new Set([7]));
  const part = setup({ main: [{ number: 70, branch: "cook/7-github", merged: "x" }] }, "Part of #7\n\nrest");
  await part.run([issue(7)], []);
  assert.deepEqual([closedUnmerged, open, busy, part].map((s) => s.closed.length), [0, 0, 0, 0]);
});

test("a ticket without in-pass is not read at all", async () => {
  const { closed, run } = setup({ main: [{ number: 70, branch: "cook/7-github", merged: "x" }] });
  await run([issue(7, { labels: ["fire"] })], []);
  assert.deepEqual(closed, []);
});

test("the latest merged PR of a ticket decides, whatever the order: an earlier `Part of` delivery does not keep it open", async () => {
  const prs = [{ number: 60, branch: "cook/7-github", merged: "2026-12-18T10:00:00Z" }, { number: 70, branch: "cook/7-github", merged: "2026-12-19T17:58:08Z" }];
  for (const order of [prs, [...prs].reverse()]) {
    const { closed, run } = setup({ main: order }, { 60: "Part of #7\n\nrest", 70: "final" });
    await run([issue(7)], []);
    assert.deepEqual(closed, [[7, "Delivered: merged in https://x/pull/70.", "completed"]]);
  }
});

test("a taken ticket with a running cook stays open even when an old PR of its branch is merged (#6088)", async () => {
  const { closed, labels, run } = setup({ main: [{ number: 70, branch: "cook/7-github", merged: "2026-12-19T22:51:00Z" }] });
  await run([issue(7, { labels: ["fire", "taken"] })], [], new Set([7]));
  assert.deepEqual([closed, labels], [[], []]);
});
