// A kitchen that restarts on two in-pass tickets with green, conflict-free PRs idle for hours launches a pass for each, the repair of main first (#6194).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { readSettings } from "../../src/shared/design/review-file.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh, turnsUntil } from "../support/fake-kitchen.ts";
import { designKitchen } from "../support/kitchen-scenes.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("a fresh kitchen on the project's own kitchen.json launches a pass for each of two idle in-pass tickets with green PRs, the prio:0 repair first (#6194, regression of #6190)", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const repair = fake.add("Repair main: a test fails", ["fire", "in-pass", "repair-main", "prio:0"]);
  const other = fake.add("Another delivery", ["fire", "in-pass"]);
  sh(seed, "checkout", "-q", "-b", "work");
  for (const n of [repair, other]) { sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", `#${n} — work`); sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`); }
  fake.prs.push({ number: 100, head: `cook/${repair}-github`, checks: "SUCCESS", merged: false, base: "main" }, { number: 101, head: `cook/${other}-github`, checks: "SUCCESS", merged: false, base: "main" });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const passes: string[] = [], lines: string[] = [];
  const read = readSettings(readFileSync(join(import.meta.dirname, "..", "..", "..", ".brigade", "kitchen.json"), "utf8"));
  assert.ok(!("unreadable" in read), "the repository's kitchen.json is readable");
  const settings = read;
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "pass") passes.push(input); return { command: agent, args: [], input, cwd, env, secrets: {} }; }, places: () => 2, settings: () => settings, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => Date.parse("2026-12-22T07:00:00Z"), log: (line) => lines.push(line) });
  await kitchen.turn();
  assert.equal(passes.length, 2, lines.join("\n"));
  assert.match(passes[0] ?? "", /Repair main/, "the repair of main goes first");
  await turnsUntil(() => fake.prs.every((pr) => pr.merged), kitchen.turn); // both PRs get their verdict
  assert.equal(passes.length, 2, "one pass each, none judged twice");
});

test("a green, conflict-free in-pass ticket whose proof is still drawn after 30 minutes gets its pass, its proof unseen, whatever holds it (#6269, regression of #6264)", async () => {
  const clock = { t: Date.parse("2026-12-22T12:00:00Z") };
  const k = designKitchen({ design: "chef", now: () => clock.t, proof: () => new Promise<string | null>(() => {}) }); // a tool that never ends: the ticket is held "making"
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.equal(k.passes(), 0, "the proof is drawn: the pass waits at first");
  clock.t += 31 * 60_000;
  await kitchen.turn();
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited 31 minutes with no pass\n${k.lines.join("\n")}`);
});
