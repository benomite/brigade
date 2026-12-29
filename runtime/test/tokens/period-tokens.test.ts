import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { periodTokens } from "../../src/token-report/period-tokens.ts";

const NOW = new Date(2026, 11, 30, 15, 0);
const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();
const run = (name: string, when: number, role: string, issue: number | null, tokens: number) => JSON.stringify({ run: name, at: when, role, issue, engine: "claude", tokens });

function station(lines: string[]): string {
  const root = mkdtempSync(join(tmpdir(), "period-"));
  mkdirSync(join(root, "kitchen", "shop"), { recursive: true });
  writeFileSync(join(root, "kitchen", "shop", "tokens.jsonl"), `${lines.join("\n")}\n`);
  return root;
}

const host = {
  queue: async () => ({ issues: [], prs: [], epicBranches: [7] }),
  mergedPrs: async (target: string) => target === "epic/7" ? [
    { number: 6, opened: "", merged: new Date(at(30, 11)).toISOString(), branch: "cook/14" },
    { number: 7, opened: "", merged: new Date(at(29, 11)).toISOString(), branch: "cook/10" },
  ] : [
    { number: 1, opened: "", merged: new Date(at(30, 9)).toISOString(), branch: "cook/10" },
    { number: 2, opened: "", merged: new Date(at(28, 9)).toISOString(), branch: "cook/11" },
    { number: 3, opened: "", merged: new Date(at(20, 9)).toISOString(), branch: "cook/12" },
    { number: 4, opened: "", merged: null, branch: "cook/13" },
    { number: 5, opened: "", merged: new Date(at(30, 10)).toISOString(), branch: "epic/5" },
  ],
};

test("the day and the week split tokens by role, runs with no ticket included, and each total is the sum of the period's runs", async () => {
  const root = station([
    run("a", at(30, 8), "cook", 10, 1000),
    run("b", at(30, 9), "pass", 10, 200),
    run("c", at(30, 10), "manager", null, 30),
    run("d", at(29, 10), "supervisor", null, 4),
    run("e", at(28, 10), "closer", 11, 5000),
    run("old", at(27, 23), "cook", 12, 999_999),
  ]);
  const read = JSON.parse(await periodTokens(root, "shop", "main", host, NOW));
  assert.deepEqual(read.day.roles, { cook: 1000, pass: 200, manager: 30, supervisor: 0, closer: 0 });
  assert.equal(read.day.total, 1230);
  assert.deepEqual(read.week.roles, { cook: 1000, pass: 200, manager: 30, supervisor: 4, closer: 5000 });
  assert.equal(read.week.total, 6234);
  assert.deepEqual(read.day.noTicket, { cook: 0, pass: 0, manager: 30, supervisor: 0, closer: 0 });
  assert.deepEqual(read.week.noTicket, { cook: 0, pass: 0, manager: 30, supervisor: 4, closer: 0 });
  assert.equal(typeof read.timeZone, "string");
  assert.equal(read.day.since, new Date(2026, 11, 30).toISOString());
  assert.equal(read.week.since, new Date(2026, 11, 28).toISOString());
});

test("the work of a period counts tickets merged, sends back, and tickets taken again by a cook", async () => {
  const root = station([
    run("a", at(20, 8), "cook", 10, 1),
    run("b", at(30, 8), "cook", 10, 1),
    run("c", at(30, 9), "cook", 11, 1),
    run("d", at(29, 9), "cook", 12, 1),
    run("e", at(29, 10), "cook", 12, 1),
  ]);
  for (const [ticket, when] of [[10, at(28, 12)], [10, at(30, 8)], [11, at(20, 8)]]) appendFileSync(join(root, "kitchen", "shop", "sent-back.jsonl"), `${JSON.stringify({ ticket, at: when })}\n`);
  const read = JSON.parse(await periodTokens(root, "shop", "main", host, NOW));
  assert.deepEqual(read.day.work, { merged: 2, sentBack: 1, reworked: 1 });
  assert.deepEqual(read.week.work, { merged: 3, sentBack: 2, reworked: 2 });
});

test("a project with no run yet reads as zero", async () => {
  const root = mkdtempSync(join(tmpdir(), "period-"));
  const read = JSON.parse(await periodTokens(root, "shop", "main", { queue: async () => ({ issues: [], prs: [], epicBranches: [] }), mergedPrs: async () => [] }, NOW));
  assert.equal(read.week.total, 0);
  assert.deepEqual(read.week.work, { merged: 0, sentBack: 0, reworked: 0 });
});

test("the period never reads a ticket's comments and reads the merged PRs once per cache period", async () => {
  const root = station([run("a", at(30, 8), "cook", 10, 1)]);
  let mergedReads = 0;
  const counting = { ...host, mergedPrs: async (target: string) => (mergedReads++, host.mergedPrs(target)) };
  const first = await periodTokens(root, "shop", "main", counting, NOW);
  const readsOfFirst = mergedReads;
  const second = await periodTokens(root, "shop", "main", counting, new Date(NOW.getTime() + 60_000));
  assert.equal(mergedReads, readsOfFirst);
  assert.equal(second, first);
  await periodTokens(root, "shop", "main", counting, new Date(NOW.getTime() + 11 * 60_000));
  assert.equal(mergedReads, readsOfFirst * 2);
});
