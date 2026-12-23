// The proof queue of the design review: a proof that waits on its setup, and the half hour a held proof waits (split from kitchen-design-review.test.ts so its Windows part fits, #6313).
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sh, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { designKitchen, proofTools } from "../support/kitchen-scenes.ts";
import type { ProofRun } from "../../src/design/proof.ts";

test("a proof whose tool waits on its setup holds only reviews: the turn ends, another ticket is taken meanwhile, its proof waits its turn behind the first, never beside it, and is compared with the same render of the base (#6153, #6259)", async () => {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve)), draw = proofTools().proof as ProofRun, ran: number[] = [];
  const k = designKitchen({ design: "chef", proof: async (folder, tool, npm, setup) => { ran.push(setup?.issue ?? 0); if (setup?.issue === 1) await released; return draw(folder, tool, npm, setup); } });
  const n = k.fake.add("Draw another thing", ["fire"]), other = k.fake.issues.get(n) as FakeIssue;
  await turnsUntil(() => k.lines.some((line) => new RegExp(`^#${n} review held back \\(PR #\\d+\\): its proof tool still runs`).test(line)), k.kitchen.turn, 10);
  assert.ok(k.lines.includes("#1 review held back (PR #100): its proof tool still runs, the other tickets go on"), k.lines.join("\n"));
  assert.deepEqual([k.passes(), ran], [0, [1]], "the other ticket was taken and delivered, its proof waits for #1's: never two at once");
  release();
  await turnsUntil(() => k.ticket.labels.includes("parked:chef") && other.labels.includes("parked:chef"), k.kitchen.turn, 10);
  assert.match(k.inputs.filter((one) => one.kind === "pass")[0]?.input ?? "", /La cuisine a fait elle-même la preuve de docs\/captures\/1\/ avec l'outil de la review, sur la base et sur cette livraison \(1 écran/);
  assert.deepEqual(ran, [1, 1, n], "#1's base, then its head; the other's head alone, against that base");
});

test("every green in-pass ticket gets a pass or a place in the proof queue within a few turns, however many proofs are already queued ahead of it (#6273)", async () => {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve)), draw = proofTools().proof as ProofRun;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], proof: async (folder, tool, npm, setup) => { if ((setup?.issue ?? 0) <= 2) await released; return draw(folder, tool, npm, setup); } });
  const numbers = [1, ...[2, 3, 4, 5].map((i) => k.fake.add(`Draw thing ${i}`, ["fire", "in-pass"]))];
  for (const [i, n] of numbers.entries()) {
    writeFileSync(join(k.seed, "feature.txt"), `work ${n}`);
    sh(k.seed, "add", "feature.txt");
    sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", `#${n} — work`);
    sh(k.seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`);
    sh(k.seed, "reset", "-q", "--hard", "HEAD~1");
    if (i > 0) k.fake.prs.push({ number: 100 + i, head: `cook/${n}-github`, checks: "SUCCESS", merged: false, base: "main" });
  }
  if (k.fake.prs.length < numbers.length) k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  for (let i = 0; i < 6; i++) await k.kitchen.turn();
  const waiting = (n: number) => k.lines.some((line) => line.startsWith(`#${n} review held back`) || line.startsWith(`#${n} in review`));
  assert.deepEqual(numbers.filter((n) => !waiting(n)), [], `every ticket's proof is made or waits its turn: ${k.lines.join("\n")}`);
  release();
  await turnsUntil(() => k.passes() >= numbers.length, k.kitchen.turn, 30);
  assert.equal(k.passes(), numbers.length, "each gets its pass once the proofs ahead are drawn, two at a time at most");
});

test("green in-pass tickets whose proofs wait in the queue for over half an hour get their pass, the proof unseen: nothing waits for ever (#6293, regression of #6273)", async () => {
  let at = 1_000_000;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], now: () => at, proof: () => new Promise(() => {}) });
  const numbers = [1, ...[2, 3].map((i) => k.fake.add(`Draw thing ${i}`, ["fire", "in-pass"]))];
  k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  for (const [i, n] of numbers.entries()) {
    writeFileSync(join(k.seed, "feature.txt"), `work ${n}`);
    sh(k.seed, "add", "feature.txt");
    sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", `#${n} — work`);
    sh(k.seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`);
    sh(k.seed, "reset", "-q", "--hard", "HEAD~1");
    if (i > 0) k.fake.prs.push({ number: 100 + i, head: `cook/${n}-github`, checks: "SUCCESS", merged: false, base: "main" });
  }
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(k.passes(), 0, "the proofs are still queued");
  at += 31 * 60_000;
  for (let i = 0; i < 6; i++) await k.kitchen.turn();
  assert.equal(k.passes(), numbers.length, k.lines.join("\n"));
});

test("a ticket whose proof is queued is held for the whole half hour, not launched at its next turn: the pass waits 30 minutes, not one turn (#6293)", async () => {
  let at = 1_000_000;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], now: () => at, proof: () => new Promise<string | null>(() => {}) });
  k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  writeFileSync(join(k.seed, "feature.txt"), "work 1");
  sh(k.seed, "add", "feature.txt");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "#1 — work");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  at += 10 * 60_000;
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  assert.equal(k.passes(), 0, `still held after 10 minutes: ${k.lines.join("\n")}`);
  at += 21 * 60_000;
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  assert.equal(k.passes(), 1, "launched unseen after half an hour");
});

test("a kitchen that restarts every 20 minutes (each merge updates it) still launches a pass whose proof waits over half an hour in all: the wait survives the restart (#6311, regression of #6293)", async () => {
  let at = 1_000_000;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], now: () => at, proof: () => new Promise<string | null>(() => {}) });
  k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  writeFileSync(join(k.seed, "feature.txt"), "work 1");
  sh(k.seed, "add", "feature.txt");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "#1 — work");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  let kitchen = k.restart();
  for (let i = 0; i < 2; i++) await kitchen.turn();
  at += 20 * 60_000;
  kitchen = k.restart();
  for (let i = 0; i < 2; i++) await kitchen.turn();
  assert.equal(k.passes(), 0, `a restart launches nothing early: ${k.lines.join("\n")}`);
  at += 11 * 60_000;
  kitchen = k.restart();
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.equal(k.passes(), 1, k.lines.join("\n"));
});

test("a ticket that leaves in-pass without a pass loses its wait: back in the pass, it waits its half hour anew (#6311)", async () => {
  let at = 1_000_000;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], now: () => at, proof: () => new Promise<string | null>(() => {}) });
  k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  writeFileSync(join(k.seed, "feature.txt"), "work 1");
  sh(k.seed, "add", "feature.txt");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "#1 — work");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  k.ticket.labels = ["fire"];
  at += 20 * 60_000;
  await k.kitchen.turn();
  k.ticket.labels = ["fire", "in-pass"];
  at += 11 * 60_000;
  const kitchen = k.restart();
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.equal(k.passes(), 0, `the earlier wait is forgotten: ${k.lines.join("\n")}`);
});
