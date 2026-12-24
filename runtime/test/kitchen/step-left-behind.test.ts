// A step that never answers never keeps the in-pass tickets from their passes (#6231): the decision is reached, and one review hung on a call does not hold the others, an epic's merge pull request included.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

async function kitchenWith(hang: (args: string[]) => boolean) {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const numbers = [fake.add("Delivery 1", ["fire", "in-pass"]), fake.add("Delivery 2", ["fire", "in-pass"]), fake.add("Delivery 3", ["fire", "in-pass"])];
  const epic = fake.add("An epic", ["fire", "in-pass", "epic"]);
  sh(seed, "checkout", "-q", "-b", "work");
  for (const n of numbers) { sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", `#${n} — work`); sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`); }
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", `#${epic} — epic`); sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.prs.push(...numbers.map((n, i) => ({ number: 100 + i, head: `cook/${n}-github`, checks: "SUCCESS" as const, merged: false, base: "main" })), { number: 110, head: `epic/${epic}`, checks: "SUCCESS" as const, merged: false, base: "main" });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const gh: Gh = (args, input) => (hang(args) ? new Promise<string>(() => {}) : fake.gh(args, input));
  const passes: string[] = [], lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "pass") passes.push(input); return { command: agent, args: [], input, cwd, env, secrets: {} }; }, places: () => 4, passPlaces: 4, stepLimitMs: 3000, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => Date.parse("2026-12-22T11:08:00Z"), log: (line) => lines.push(line) });
  return { kitchen, passes, lines, numbers, epic };
}

test("an upkeep step hung on a call is left behind at its limit: the turn still launches a pass for each green in-pass ticket and the epic's merge PR", async () => {
  // The read of the base's head (the upkeep that runs a red main again) never answers: without a limit the turn never reached its decision.
  const { kitchen, passes, lines } = await kitchenWith((args) => args[0] === "api" && (args[1]?.startsWith("repos/o/r/commits?sha=main") ?? false));
  await kitchen.turn();
  assert.equal(passes.length, 4, lines.join("\n"));
});

test("a review hung on a call is left behind at its limit: the other in-pass tickets get their passes in the same turn", async () => {
  const { kitchen, passes, lines } = await kitchenWith((args) => args[0] === "pr" && args[1] === "view" && args[2] === "100");
  await kitchen.turn();
  assert.equal(passes.length, 3, lines.join("\n"));
  assert.ok(lines.some((line) => /the pass of #\d+ did not end/.test(line)), lines.join("\n"));
});
