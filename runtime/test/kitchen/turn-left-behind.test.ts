// A turn blocked on one call never holds back the in-pass tickets (#6213): the next turn launches their passes, and the blocked turn, once it wakes, acts on nothing.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh, turnsUntil } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("in-pass tickets with green PRs idle for hours get their passes while an earlier turn is blocked on a call; that turn, woken later, launches nothing more", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const numbers = [1, 2, 3].map((n) => fake.add(`Delivery ${n}`, ["fire", "in-pass"]));
  sh(seed, "checkout", "-q", "-b", "work");
  for (const n of numbers) { sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", `#${n} — work`); sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`); }
  fake.prs.push(...numbers.map((n, i) => ({ number: 100 + i, head: `cook/${n}-github`, checks: "SUCCESS" as const, merged: false, base: "main" })));
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  // The first read of the queue blocks until `wake`; every later call goes through.
  let wake = () => {}, entered = () => {}, blocked = false;
  const reached = new Promise<void>((resolve) => (entered = resolve));
  const gate = new Promise<void>((resolve) => (wake = resolve));
  const gh: Gh = async (args, input) => { if (!blocked && args[0] === "api" && args[1] === "graphql") { blocked = true; entered(); const answer = await fake.gh(args, input); await gate; return answer; } return fake.gh(args, input); };
  const passes: string[] = [], lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "pass") passes.push(input); return { command: agent, args: [], input, cwd, env, secrets: {} }; }, places: () => 3, passPlaces: 3, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => Date.parse("2026-12-22T07:00:00Z"), log: (line) => lines.push(line) });
  const stuck = kitchen.turn();
  await reached; // the turn is at its first call, however slow the machine
  assert.ok(blocked, "the first turn is blocked on its call (its answer is read, the turn waits)");
  await kitchen.turn();
  const launched = passes.length;
  assert.equal(launched, 3, lines.join("\n"));
  await turnsUntil(() => fake.prs.every((pr) => pr.merged), kitchen.turn); // each pass gives its verdict
  wake(); // the old turn wakes on a queue read before all that: it would judge the three deliveries again
  await stuck;
  assert.equal(passes.length, launched, `the turn left behind launches no second pass\n${lines.join("\n")}`);
});
