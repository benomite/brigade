import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { diagnose, type Facts, type Job, type Run } from "../diagnosis.ts";

const script = fileURLToPath(new URL("../diagnosis.ts", import.meta.url));
const ok = (name: string): Job => ({ name, status: "completed", conclusion: "success", runner_name: "GitHub Actions 1" });
const skipped = (name: string): Job => ({ name, status: "completed", conclusion: "skipped", runner_name: "" });
const noRunner: Job = { id: 41, name: "mac", status: "completed", conclusion: "cancelled", runner_name: "", labels: ["macos-15"], html_url: "https://github.com/o/r/actions/runs/1/job/41", steps: [] };
const buildError: Job = { id: 42, name: "windows", status: "completed", conclusion: "failure", runner_name: "GitHub Actions 7", labels: ["windows-latest"], steps: [{ name: "Checkout", conclusion: "success" }, { name: "Construire l'installeur", conclusion: "failure" }] };
const run = (id: number, createdAt: string, jobs: Job[], attempt = 1, status = "completed"): Run => ({ databaseId: id, url: `https://github.com/o/r/actions/runs/${id}`, headSha: `${id}abcdef0123`, createdAt, status, conclusion: status === "completed" ? "failure" : null, attempt, jobs });
const facts = (runs: Run[], now = "2026-12-22T22:00:00Z", isPrivate = false): Facts => ({ now, private: isPrivate, release: { tagName: "app-v1.4.2", publishedAt: "2026-12-22T11:42:00Z" }, runs });
const dec22 = [
  run(3, "2026-12-22T20:00:00Z", [ok("decider"), ok("detecter-secrets"), noRunner, ok("windows"), skipped("publier"), skipped("alerter")], 2),
  run(2, "2026-12-22T15:00:00Z", [ok("decider"), ok("detecter-secrets"), noRunner, ok("windows"), skipped("publier")], 2),
  run(1, "2026-12-22T12:00:00Z", [ok("decider"), ok("detecter-secrets"), noRunner, ok("windows"), skipped("publier")]),
];

test("after hours without a published app while main moved, the ticket names the job, why, and what was already tried (#6279)", () => {
  const ticket = diagnose(facts(dec22));
  assert.ok(ticket);
  assert.equal(ticket.title, "publier-app: main was not published for 10 hours, mac got no runner");
  assert.match(ticket.body, /since `app-v1\.4\.2` \(2026-12-22 11:42 UTC\), 10 hours ago, while main moved: 3 runs/);
  assert.match(ticket.body, /- `mac` \(runs-on `macos-15`\): no runner was assigned: GitHub gave the job no machine.*The same in 3 of the 3 runs/);
  assert.doesNotMatch(ticket.body, /`windows`/, "a job that succeeded is not named");
  assert.match(ticket.body, /## What was already tried\n\n- https:\/\/github\.com\/o\/r\/actions\/runs\/3 on `3abcdef`, started 2026-12-22 20:00 UTC: 2 attempts \(1 rerun\), failure\.\n.*runs\/2.*\n.*runs\/1 .*1 attempt \(no rerun\)/);
  assert.match(ticket.body, /`runs-on` of `mac` in `\.github\/workflows\/publier-app\.yml`/);
  assert.match(ticket.body, /<!-- publier-app-diagnosis: 3\.2:mac=no-runner -->$/);
});

test("the kitchen takes the ticket: its title is the repository's publication alert (#6279)", async () => {
  const { trustedIssue } = await import("../../../runtime/src/shared/trust.ts");
  const ticket = diagnose(facts(dec22));
  assert.ok(ticket);
  assert.equal(trustedIssue({ association: "NONE", labels: [], title: ticket.title, login: "github-actions[bot]", bot: true }), true);
});

test("a build error is named with its failing step and how to read its log (#6279)", () => {
  const ticket = diagnose(facts([run(5, "2026-12-22T12:00:00Z", [ok("decider"), ok("mac"), buildError, skipped("publier")])]));
  assert.ok(ticket);
  assert.equal(ticket.title, "publier-app: main was not published for 10 hours, windows failed to build");
  assert.match(ticket.body, /- `windows` \(runs-on `windows-latest`\): a build error at step `Construire l'installeur`, on runner `GitHub Actions 7`/);
  assert.match(ticket.body, /read the log of the step `Construire l'installeur` \(`gh run view --job 42 --log-failed`\) and fix the build/);
});

test("the ticket never asks the chef to act when no human gesture is needed (#6279)", () => {
  for (const runs of [dec22, [run(5, "2026-12-22T12:00:00Z", [ok("decider"), noRunner, buildError])]]) {
    const ticket = diagnose(facts(runs));
    assert.ok(ticket);
    assert.doesNotMatch(`${ticket.title}\n${ticket.body}`, /chef|check (your|the|macOS) .*minutes|billing settings|ask a human|contact/i);
    assert.match(ticket.body, /No human gesture is needed: the fix is a change in this repository, made by the kitchen\./);
    assert.match(ticket.body, /The repository is public: its GitHub Actions minutes are free and unlimited, no billing, quota or spending limit is involved\./);
  }
  const prive = diagnose(facts(dec22, "2026-12-22T22:00:00Z", true));
  assert.ok(prive);
  assert.doesNotMatch(prive.body, /minutes are free/, "a private repository's minutes are not said free");
});

test("a job still waiting for a runner is named as such (#6279)", () => {
  const waiting: Job = { name: "mac", status: "queued", conclusion: null, runner_name: "", labels: ["macos-15"], created_at: "2026-12-22T18:00:00Z" };
  const ticket = diagnose(facts([run(6, "2026-12-22T18:00:00Z", [ok("decider"), waiting, ok("windows")], 1, "in_progress"), ...dec22.slice(1)]));
  assert.ok(ticket);
  assert.match(ticket.body, /- `mac` \(runs-on `macos-15`\): waiting for a runner since 2026-12-22 18:00 UTC/);
  assert.match(ticket.title, /mac got no runner$/);
});

test("no ticket before a few hours, when main did not move, or while a newer run builds (#6279)", () => {
  assert.equal(diagnose(facts(dec22.slice(2), "2026-12-22T14:00:00Z")), undefined, "under three hours");
  assert.equal(diagnose(facts([])), undefined, "no run since the last publication");
  assert.equal(diagnose(facts([run(7, "2026-12-22T12:00:00Z", [ok("decider"), skipped("detecter-secrets"), skipped("mac"), skipped("publier")])])), undefined, "a run that did not change the app");
  const building = run(8, "2026-12-22T21:50:00Z", [ok("decider"), { ...ok("mac"), status: "in_progress", conclusion: null }], 1, "in_progress");
  assert.equal(diagnose(facts([building, ...dec22])), undefined, "a newer run builds and may publish");
  assert.equal(diagnose({ ...facts(dec22), release: { tagName: "app-v1.4.3", publishedAt: "2026-12-22T21:00:00Z" } }), undefined, "published since those runs");
});

test("the command reads the facts on stdin and prints the ticket, nothing when none is due (#6279)", () => {
  const play = (input: unknown) => execFileSync("node", [script], { input: JSON.stringify(input), encoding: "utf8" });
  assert.equal(JSON.parse(play(facts(dec22))).key, "3.2:mac=no-runner");
  assert.equal(play(facts([])), "");
});
