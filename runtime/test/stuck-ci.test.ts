import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stuckCiWatch, STUCK_MS } from "../src/stuck-ci.ts";
import type { Issue, PullRequest } from "../src/kitchen/decide.ts";

const issue = (labels: string[]): Issue => ({ number: 7, title: "epic", labels, trusted: true, dependsOn: [] });
const pr = (checks: PullRequest["checks"], head = "abc1234"): PullRequest => ({ number: 70, issue: 7, checks, failing: [], conflicting: false, head });

function setup() {
  const calls: string[][] = [], said: string[] = [], labelled: Array<[number, string[], string[]]> = [], clock = { t: 0 };
  const gh = async (args: string[]) => {
    calls.push(args);
    return args[0] === "api" ? JSON.stringify({ workflow_runs: [{ id: 5, status: "queued" }, { id: 6, status: "completed" }] }) : "";
  };
  const act = { labels: async (n: number, add: string[], remove: string[] = []) => void labelled.push([n, add, remove]), comment: async (_n: number, body: string) => { said.push(body); return ""; } };
  const run = stuckCiWatch({ file: join(mkdtempSync(join(tmpdir(), "stuck-")), "s.json"), gh, repo: "o/r", act, now: () => clock.t, log: () => {} });
  return { calls, said, labelled, clock, run };
}

test("a CI still running within the timeout is left alone", async () => {
  const { calls, clock, run } = setup();
  await run({ issues: [issue(["epic", "in-pass"])], prs: [pr("pending")] });
  clock.t = STUCK_MS - 1;
  await run({ issues: [issue(["epic", "in-pass"])], prs: [pr("pending")] });
  assert.deepEqual(calls, []);
});

test("a CI pending past the timeout is cancelled and restarted once, then the ticket is parked", async () => {
  const { calls, said, labelled, clock, run } = setup();
  const state = { issues: [issue(["epic", "in-pass"])], prs: [pr("pending")] };
  await run(state);
  clock.t = STUCK_MS;
  await run(state);
  assert.deepEqual(calls.map((c) => c.slice(0, 2).join(" ")), ["api repos/o/r/actions/runs?head_sha=abc1234&per_page=50", "run cancel", "pr close", "pr reopen"]);
  assert.deepEqual(calls[1], ["run", "cancel", "5", "-R", "o/r"]);
  await run(state);
  assert.equal(calls.length, 4, "restarted once per head");
  assert.deepEqual(labelled, []);
  clock.t = 2 * STUCK_MS;
  await run(state);
  assert.deepEqual(labelled, [[7, ["parked"], ["in-pass", "taken"]]]);
  assert.match(said[0] as string, /pending for 60 minutes/);
});

test("a result, or a new head, restarts the count", async () => {
  const { calls, clock, run } = setup();
  await run({ issues: [], prs: [pr("pending")] });
  clock.t = STUCK_MS - 1;
  await run({ issues: [], prs: [pr("pending", "def5678")] });
  clock.t = STUCK_MS + 5;
  await run({ issues: [], prs: [pr("success", "def5678")] });
  await run({ issues: [], prs: [pr("pending", "def5678")] });
  clock.t = 2 * STUCK_MS;
  await run({ issues: [], prs: [pr("pending", "def5678")] });
  assert.deepEqual(calls, []);
});

test("a head with no run at all, while another PR has a CI, is restarted like a pending one (#5438)", async () => {
  const { calls, clock, run } = setup();
  const other: PullRequest = { ...pr("success"), number: 71, issue: 8, head: "fff" };
  await run({ issues: [], prs: [pr("none"), other] });
  clock.t = STUCK_MS;
  await run({ issues: [], prs: [pr("none"), other] });
  assert.deepEqual(calls.map((c) => c.slice(0, 2).join(" ")), ["api repos/o/r/actions/runs?head_sha=abc1234&per_page=50", "run cancel", "pr close", "pr reopen"]);
});

test("a head with no run in a project with no CI at all is left alone", async () => {
  const { calls, clock, run } = setup();
  await run({ issues: [], prs: [pr("none")] });
  clock.t = 2 * STUCK_MS;
  await run({ issues: [], prs: [pr("none")] });
  assert.deepEqual(calls, []);
});
