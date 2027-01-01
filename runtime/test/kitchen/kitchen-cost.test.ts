// A ticket's cost on the ticket itself (#4046): the tokens its runs spent add up in one `spent:<n>` label.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { engine } from "../../src/engine/index.ts";
import { recordCost, spentLabel, tokensOfLabel } from "../../src/kitchen/run-cost.ts";
import { readTokenRecords, tokenLedgerFile } from "../../src/tokens/token-ledger.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { gitCli } from "../../src/shared/index.ts";
import { AGENT, fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";
import type { Finished, Kind } from "../../src/kitchen/runs.ts";

const ticket = (labels: string[]) => ({ number: 7, title: "t", body: "", open: true, created: "", labels, trusted: true });
const ledger = mkdtempSync(join(tmpdir(), "ledger-"));
const turn = (usage: object) => JSON.stringify({ type: "result", result: "x", usage });

test("a stream's tokens are the input, output and cache writes of each turn, never the cache reads, and a broken line counts for nothing", () => {
  const stream = [turn({ input_tokens: 10, output_tokens: 20, cache_creation_input_tokens: 5, cache_read_input_tokens: 9_000_000 }), "{not json", turn({ output_tokens: 100 }), JSON.stringify({ type: "assistant", usage: { output_tokens: 7 } })].join("\n");
  assert.equal(engine.readQuota(stream), 135);
  assert.equal(engine.readQuota(""), 0);
});

test("the label rounds to two figures and reads back as the same size", () => {
  assert.deepEqual([4, 340, 3300, 43_300, 340_000, 1_234_567].map(spentLabel), ["spent:1k", "spent:1k", "spent:3k", "spent:43k", "spent:340k", "spent:1.2m"]);
  assert.deepEqual(["spent:43k", "spent:1.2m", "try:2", "spent:k"].map(tokensOfLabel), [43_000, 1_200_000, 0, 0]);
  assert.equal(spentLabel(999_900), "spent:1.0m");
});

test("a finished run adds its tokens to the ticket's label, replacing the old one; a run that spent nothing, or a missing ticket, writes nothing; a failed write is logged, not thrown", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cost-"));
  const run = { issue: 7, dir } as Finished;
  writeFileSync(join(dir, "stream.jsonl"), `${turn({ output_tokens: 60_000 })}\n`);
  const calls: Array<[number, string[], string[]]> = [], lines: string[] = [];
  const act = { labels: async (issue: number, add: string[], remove: string[] = []) => { calls.push([issue, add, remove]); } };
  await recordCost(run, ticket(["taken", "spent:40k"]), act, ledger, (line) => lines.push(line));
  assert.deepEqual(calls, [[7, ["spent:100k"], ["spent:40k"]]]);
  await recordCost(run, undefined, act, ledger, () => {});
  await recordCost({ ...run, issue: null } as Finished, ticket([]), act, ledger, () => {});
  writeFileSync(join(dir, "stream.jsonl"), `${turn({})}\n`);
  await recordCost(run, ticket([]), act, ledger, () => {});
  assert.equal(calls.length, 1);
  writeFileSync(join(dir, "stream.jsonl"), `${turn({ output_tokens: 5000 })}\n`);
  await recordCost(run, ticket([]), { labels: async () => { throw new Error("offline"); } }, ledger, (line) => lines.push(line));
  assert.deepEqual(lines, ["undefined its cost was not written — offline"]);
});

test("through the kitchen, the cook's and the pass's tokens end as one `spent` label on the ticket", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const agent = join(root, "cost-agent.sh");
  writeFileSync(agent, AGENT.replace(`,"result":"Done:`, `,"usage":{"output_tokens":3000},"result":"Done:`).replace(`'{"type":"result","result":"fine`, `'{"type":"result","usage":{"output_tokens":40000},"result":"fine`), { mode: 0o755 });
  const env = { ...ENV_GIT }, lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await turnsUntil(() => (fake.issues.get(issue)?.labels ?? []).some((label) => label === "spent:43k"), kitchen.turn);
  assert.deepEqual((fake.issues.get(issue)?.labels ?? []).filter((label) => label.startsWith("spent:")), ["spent:43k"], lines.join("\n"));
});

test("a cook's engine is written on its ticket as `engine:<id>`, replacing another; a run with no record writes none; (#5861)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cost-engine-"));
  const calls: Array<[number, string[], string[]]> = [];
  const act = { labels: async (issue: number, add: string[], remove: string[] = []) => { calls.push([issue, add, remove]); } };
  writeFileSync(join(dir, "stream.jsonl"), `${turn({ output_tokens: 60_000 })}\n`);
  await recordCost({ issue: 7, dir, kind: "cook", engine: "claude-subscription" } as Finished, ticket(["engine:codex"]), act, ledger, () => {});
  assert.deepEqual(calls, [[7, ["engine:claude-subscription"], ["engine:codex"]], [7, ["spent:60k"], []]]);
  calls.length = 0;
  await recordCost({ issue: 7, dir, kind: "cook" } as Finished, ticket([]), act, ledger, () => {});
  await recordCost({ issue: 7, dir, kind: "pass", engine: "claude-subscription" } as Finished, ticket(["engine:codex"]), act, ledger, () => {});
  assert.deepEqual(calls.map(([, add]) => add), [["spent:60k"], ["spent:60k"]]);
});

test("a cook run on a named model writes it in its engine label, `engine:<id>:<model>`, cut to GitHub's 50 characters (#6734)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "cost-model-"));
  const calls: Array<[number, string[], string[]]> = [];
  const act = { labels: async (issue: number, add: string[], remove: string[] = []) => { calls.push([issue, add, remove]); } };
  writeFileSync(join(dir, "stream.jsonl"), "");
  await recordCost({ issue: 7, dir, kind: "cook", engine: "endpoint", model: "qwen2.5-coder:32b" } as Finished, ticket(["engine:claude-subscription"]), act, ledger, () => {});
  await recordCost({ issue: 8, dir, kind: "cook", engine: "endpoint", model: "organisation/a-very-long-model-name-for-the-label" } as Finished, ticket([]), act, ledger, () => {});
  assert.deepEqual(calls, [[7, ["engine:endpoint:qwen2.5-coder:32b"], ["engine:claude-subscription"]], [8, ["engine:endpoint:organisation/a-very-long-model-nam"], []]]);
});

test("every finished run is recorded once, by role, ticket and engine; the command prints a ticket's tokens by role, summing what the engine counted, and the label keeps the total", async () => {
  const station = mkdtempSync(join(tmpdir(), "tokens-"));
  const state = join(station, "kitchen", "demo");
  mkdirSync(state, { recursive: true });
  const file = tokenLedgerFile(state);
  const labels: string[] = [];
  const act = { labels: async (issue: number, add: string[], remove: string[] = []) => { if (issue === 7) labels.splice(0, labels.length, ...labels.filter((one) => !remove.includes(one)), ...add); } };
  const finish = async (kind: Kind, issue: number | null, started: number, tokens: number, title = "t") => {
    const dir = mkdtempSync(join(tmpdir(), "run-"));
    writeFileSync(join(dir, "stream.jsonl"), `${turn({ output_tokens: tokens })}\n`);
    const run = { kind, issue, started, name: issue === null ? kind : `${kind}-${issue}`, dir, engine: "claude-subscription" } as Finished;
    const found = issue === null ? undefined : { ...ticket(issue === 7 ? labels : []), number: issue, title };
    await recordCost(run, found, act, state, () => {});
    return run;
  };
  await finish("cook", 7, 1, 10_000);
  const retried = await finish("cook", 7, 2, 20_000);
  await finish("pass", 7, 3, 5000);
  await finish("manager", 7, 4, 1000);
  await finish("manager", null, 5, 700);
  await finish("cook", 8, 6, 300, "Closing pass on `main`: prune");
  const again: string[] = [];
  await recordCost(retried, ticket([]), { labels: async () => {} }, state, (line) => again.push(line));
  assert.deepEqual(again, []);
  const records = readTokenRecords(file);
  assert.equal(records.length, 6);
  assert.deepEqual(records.filter((one) => one.issue === null).map(({ role, engine, tokens }) => ({ role, engine, tokens })), [{ role: "manager", engine: "claude-subscription", tokens: 700 }]);
  assert.equal(records.find((one) => one.issue === 8)?.role, "closer");
  const printed = spawnSync(process.execPath, [join(import.meta.dirname, "../../src/kitchen/main.ts"), "tokens", "demo", "--by-ticket"], { env: { ...process.env, BRIGADE_STATION_DIR: station }, encoding: "utf8" });
  assert.deepEqual(JSON.parse(printed.stdout)[7], { roles: { cook: 30_000, pass: 5000, manager: 1000, supervisor: 0, closer: 0 }, total: 36_000 });
  assert.deepEqual(labels.filter((label) => label.startsWith("spent:")), ["spent:36k"]);
});
