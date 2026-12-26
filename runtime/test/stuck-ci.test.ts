import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stuckCiWatch, STUCK_MS, NO_RUN_MS } from "../src/ci/stuck-ci.ts";
import { gestures } from "../src/code-host/registry.ts";
import type { Issue, PullRequest } from "../src/kitchen/decide.ts";

const issue = (labels: string[]): Issue => ({ number: 7, title: "epic", labels, trusted: true, dependsOn: [] });
const pr = (checks: PullRequest["checks"], head = "abc1234", suite = false): PullRequest => ({ number: 70, issue: 7, checks, failing: [], conflicting: false, head, ...(suite ? { suite } : {}) });

function setup(runs: unknown[] = [{ id: 5, status: "queued" }, { id: 6, status: "completed" }]) {
  const calls: string[][] = [], said: string[] = [], labelled: Array<[number, string[], string[]]> = [], clock = { t: 0 };
  const gh = async (args: string[]) => {
    calls.push(args);
    return args[0] === "api" ? JSON.stringify({ workflow_runs: runs }) : "";
  };
  const act = { labels: async (n: number, add: string[], remove: string[] = []) => void labelled.push([n, add, remove]), comment: async (_n: number, body: string) => { said.push(body); return ""; } };
  const run = stuckCiWatch({ file: join(mkdtempSync(join(tmpdir(), "stuck-")), "s.json"), act: { ...gestures(gh, "o/r"), ...act }, now: () => clock.t, log: () => {} });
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
  assert.equal(calls.filter((c) => c[0] === "pr").length, 2, "restarted once per head");
  assert.deepEqual(labelled, []);
  clock.t = 2 * STUCK_MS;
  await run(state);
  assert.deepEqual(labelled, [[7, ["parked"], ["in-pass", "taken"]]]);
  assert.match(said[0] as string, /pending for 60 minutes/);
  assert.match(said[0] as string, /run 5 \(undefined, undefined\): queued; run 6 .*: completed/);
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

test("an in-pass PR with no CI run, alone in the project, is restarted then its ticket parked (#5824)", async () => {
  const { calls, labelled, clock, run } = setup([]);
  const state = { issues: [issue(["in-pass"])], prs: [pr("none")] };
  await run(state);
  clock.t = STUCK_MS;
  await run(state);
  assert.deepEqual(calls.map((c) => c.slice(0, 2).join(" ")), ["api repos/o/r/actions/runs?head_sha=abc1234&per_page=50", "pr close", "pr reopen"]);
  clock.t = 2 * STUCK_MS;
  await run(state);
  assert.deepEqual(labelled, [[7, ["parked"], ["in-pass", "taken"]]]);
});

test("an in-pass PR with no CI run is restarted after NO_RUN_MS, not left waiting STUCK_MS (#5826)", async () => {
  const { calls, clock, run } = setup([]);
  const state = { issues: [issue(["in-pass"])], prs: [pr("none")] };
  await run(state);
  clock.t = NO_RUN_MS - 1;
  await run(state);
  assert.equal(calls.length, 0);
  clock.t = NO_RUN_MS;
  await run(state);
  assert.deepEqual(calls.map((c) => c.slice(0, 2).join(" ")), ["api repos/o/r/actions/runs?head_sha=abc1234&per_page=50", "pr close", "pr reopen"]);
});

test("an in-pass PR with no CI run, not started by its restart, has its branch updated, then its ticket parked (#5837)", async () => {
  const { calls, labelled, clock, run } = setup([]);
  const state = { issues: [issue(["in-pass"])], prs: [pr("none")] };
  const seen = () => calls.map((c) => c.slice(0, 2).join(" ")).filter((c) => !c.startsWith("api repos/o/r/actions"));
  await run(state);
  clock.t = NO_RUN_MS;
  await run(state);
  assert.deepEqual(seen(), ["pr close", "pr reopen"]);
  clock.t = 2 * NO_RUN_MS - 1;
  await run(state);
  assert.equal(seen().length, 2);
  clock.t = 2 * NO_RUN_MS;
  await run(state);
  assert.deepEqual(calls.at(-1), ["api", "-X", "PUT", "repos/o/r/pulls/70/update-branch"]);
  await run(state);
  assert.equal(seen().length, 3, "updated once per head");
  assert.deepEqual(labelled, []);
  clock.t = NO_RUN_MS + STUCK_MS;
  await run(state);
  assert.deepEqual(labelled, [[7, ["parked"], ["in-pass", "taken"]]]);
});

test("an in-pass PR with no run whose head changes after the update is still parked (#5837)", async () => {
  const { labelled, clock, run } = setup([]);
  await run({ issues: [issue(["in-pass"])], prs: [pr("none")] });
  clock.t = NO_RUN_MS;
  await run({ issues: [issue(["in-pass"])], prs: [pr("none")] });
  clock.t = 2 * NO_RUN_MS;
  await run({ issues: [issue(["in-pass"])], prs: [pr("none")] });
  clock.t = 2 * NO_RUN_MS + 1;
  await run({ issues: [issue(["in-pass"])], prs: [pr("none", "new5678")] });
  assert.deepEqual(labelled, []);
  clock.t = NO_RUN_MS + STUCK_MS;
  await run({ issues: [issue(["in-pass"])], prs: [pr("none", "new5678")] });
  assert.deepEqual(labelled, [[7, ["parked"], ["in-pass", "taken"]]]);
});

test("every run of the head over while a suite stays unfinished gives the PR the runs' verdict (#5484)", async () => {
  const done = (id: number, conclusion: string) => ({ id, name: "CI", event: "pull_request", status: "completed", conclusion });
  for (const [conclusion, expected] of [["success", "success"], ["failure", "failure"]] as const) {
    const { calls, clock, run } = setup([done(9, conclusion)]);
    const stale = pr("pending", "abc1234", true);
    await run({ issues: [], prs: [stale] });
    clock.t = STUCK_MS;
    await run({ issues: [], prs: [stale] });
    assert.equal(stale.checks, expected);
    assert.deepEqual(calls.map((c) => c[0]), ["api"], "nothing cancelled or reopened");
  }
  const { clock, run } = setup([done(9, "cancelled")]), cancelled = pr("pending", "abc1234", true);
  await run({ issues: [], prs: [cancelled] });
  clock.t = STUCK_MS;
  await run({ issues: [], prs: [cancelled] });
  assert.equal(cancelled.checks, "pending", "runs the kitchen cancelled are no verdict");
});

test("a pending with no unfinished Actions suite takes the runs' verdict too, re-runs after close/reopen included (#5519)", async () => {
  const done = (id: number, name: string, conclusion: string) => ({ id, name, event: "pull_request", status: "completed", conclusion });
  const { calls, clock, run } = setup([done(1, "CI", "cancelled"), done(2, "lint", "cancelled"), done(3, "CI", "success"), done(4, "lint", "success"), done(5, "e2e", "success"), done(6, "app", "success"), done(7, "docs", "skipped")]);
  const waiting = pr("pending");
  await run({ issues: [], prs: [waiting] });
  clock.t = STUCK_MS;
  await run({ issues: [], prs: [waiting] });
  assert.equal(waiting.checks, "success");
  assert.deepEqual(calls.map((c) => c[0]), ["api"], "nothing cancelled, reopened or parked");
});

test("a head that reads no check while another PR has one takes the runs' verdict when all its runs are over (#5527)", async () => {
  const done = (id: number, name: string, conclusion: string) => ({ id, name, event: "pull_request", status: "completed", conclusion });
  const { calls, clock, run } = setup([done(1, "CI", "success"), done(2, "CI", "success"), done(3, "CI", "success"), done(4, "CI", "success"), done(5, "CI", "success")]);
  const bare = pr("none"), other = { ...pr("success", "other"), number: 71, issue: 8 };
  await run({ issues: [], prs: [bare, other] });
  clock.t = STUCK_MS;
  await run({ issues: [], prs: [bare, other] });
  assert.equal(bare.checks, "success");
  assert.deepEqual(calls.map((c) => c[0]), ["api"], "nothing cancelled, reopened or parked");
});

test("the parking comment says GitHub created no run when the head has none (#5484)", async () => {
  const { said, clock, run } = setup([]);
  const state = { issues: [issue(["epic", "in-pass"])], prs: [pr("none"), { ...pr("success"), number: 71, issue: 8, head: "fff" }] };
  for (const t of [0, STUCK_MS, 2 * STUCK_MS]) { clock.t = t; await run(state); }
  assert.match(said[0] as string, /the code host created no run for this commit/);
});
