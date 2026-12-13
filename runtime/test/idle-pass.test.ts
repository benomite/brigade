import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idlePassWatch, IDLE_MS } from "../src/idle-pass.ts";
import type { Issue, PullRequest } from "../src/kitchen/decide.ts";

const issue = (labels = ["in-pass"]): Issue => ({ number: 7, title: "t", labels, trusted: true, dependsOn: [] });
const pr = (over: Partial<PullRequest> = {}): PullRequest => ({ number: 70, issue: 7, checks: "success", failing: [], conflicting: false, head: "abc1234", ...over });

function setup() {
  const labelled: Array<[number, string[], string[]]> = [], said: string[] = [], clock = { t: 0 };
  const act = { labels: async (n: number, add: string[], remove: string[] = []) => void labelled.push([n, add, remove]), comment: async (_n: number, body: string) => { said.push(body); return ""; } };
  const run = idlePassWatch({ file: join(mkdtempSync(join(tmpdir(), "idle-")), "i.json"), act, now: () => clock.t, log: () => {} });
  return { labelled, said, clock, run };
}

test("an in-pass ticket with a green conflict-free PR and no pass running goes back to the queue after 30 minutes", async () => {
  const { labelled, said, clock, run } = setup();
  const state = { issues: [issue()], prs: [pr()] };
  await run(state, []);
  clock.t = IDLE_MS - 1;
  await run(state, []);
  assert.deepEqual(labelled, []);
  clock.t = IDLE_MS;
  await run(state, []);
  assert.deepEqual(labelled, [[7, [], ["in-pass"]]]);
  assert.match(said[0] as string, /no pass running/);
});

test("a running pass, a conflict, a red or pending CI, or a new head restarts or spares the wait", async () => {
  const { labelled, clock, run } = setup();
  await run({ issues: [issue()], prs: [pr()] }, []);
  clock.t = IDLE_MS;
  await run({ issues: [issue()], prs: [pr()] }, [7]);
  await run({ issues: [issue()], prs: [pr({ conflicting: true })] }, []);
  await run({ issues: [issue()], prs: [pr({ checks: "pending" })] }, []);
  await run({ issues: [issue()], prs: [pr({ head: "def5678" })] }, []);
  clock.t = IDLE_MS * 2 - 1;
  await run({ issues: [issue()], prs: [pr({ head: "def5678" })] }, []);
  assert.deepEqual(labelled, []);
});
