// A move of old worktrees that never answers never keeps the in-pass tickets from their passes (#6257, after #6231): it ran before the decision with no limit.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { branchOf } from "../../src/code-host/github/github.ts";
import { openKitchen, plainSandbox } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("a worktree move hung in the sandbox is left behind at its limit: a green in-pass ticket still gets its pass", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const n = fake.add("Delivery", ["fire", "in-pass"]);
  sh(seed, "checkout", "-q", "-b", "work");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", `#${n} — work`); sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`);
  fake.prs.push({ number: 100, head: `cook/${n}-github`, checks: "SUCCESS" as const, merged: false, base: "main" });
  // An old worktree with a leftover file: its move commits it through the sandbox, which never answers.
  const wt = join(root, "wt", "9-github");
  sh(clone, "worktree", "add", "-q", "-b", branchOf(9), wt);
  writeFileSync(join(wt, "left.txt"), "left\n");
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const passes: string[] = [], lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), sandbox: { ...plainSandbox, write: () => new Promise<string>(() => {}) }, moveTickets: true, launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "pass") passes.push(input); return { command: agent, args: [], input, cwd, env, secrets: {} }; }, places: () => 4, passPlaces: 4, stepLimitMs: 1500, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => Date.parse("2026-12-22T21:38:00Z"), log: (line) => lines.push(line) });
  await kitchen.turn();
  assert.equal(passes.length, 1, lines.join("\n"));
  assert.ok(lines.some((line) => /tickets in worktrees could not be moved/.test(line)), lines.join("\n"));
});
