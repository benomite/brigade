// A finished run whose answer hangs on a call never keeps the in-pass tickets from their passes (#6264): it is left behind at the step's limit, read again next turn, and the decision is reached.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("a finished pass whose merge never answers does not keep the other green in-pass tickets from their passes", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const numbers = [fake.add("Delivery 1", ["fire", "in-pass"]), fake.add("Delivery 2", ["fire", "in-pass"]), fake.add("Delivery 3", ["fire", "in-pass"])];
  sh(seed, "checkout", "-q", "-b", "work");
  for (const n of numbers) { sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", `#${n} — work`); sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`); }
  fake.prs.push(...numbers.map((n, i) => ({ number: 100 + i, head: `cook/${n}-github`, checks: "SUCCESS" as const, merged: false, base: "main" })));
  // The first ticket's pass ended with a merge verdict, and its merge never answers.
  const first = numbers[0] as number, worktree = join(root, "wt", `${first}-github`);
  sh(clone, "fetch", "-q", "origin"); sh(clone, "worktree", "add", "-q", "-B", `cook/${first}-github`, worktree, `origin/cook/${first}-github`);
  const dir = join(root, "state", "runs", `pass-${first}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ kind: "pass", issue: first, pr: 100, started: 1, worktree }));
  writeFileSync(join(dir, "stream.jsonl"), `${JSON.stringify({ type: "result", result: "fine\nVERDICT: merge" })}\n`);
  writeFileSync(join(dir, "end.json"), JSON.stringify({ code: 0, signal: null, erreur: null, masques: 0 }));
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const gh: Gh = (args, input) => (args[0] === "pr" && args[1] === "merge" ? new Promise<string>(() => {}) : fake.gh(args, input));
  const passes: string[] = [], lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "pass") passes.push(input); return { command: agent, args: [], input, cwd, env, secrets: {} }; }, places: () => 4, passPlaces: 4, stepLimitMs: 500, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => Date.parse("2026-12-22T22:11:00Z"), log: (line) => lines.push(line) });
  await kitchen.turn();
  assert.equal(passes.length, 2, lines.join("\n"));
  assert.ok(lines.some((line) => /did not end: left behind/.test(line)), lines.join("\n"));
});
