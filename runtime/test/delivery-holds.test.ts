// Deliveries that did not hold (#4939): reverted, or corrected within 48 hours, read from the titles and trailers of
// the branch's history (scripts/delivery-holds/holds.ts).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { holdsOf, parseDelivery, readHistory, report, type Delivery } from "../../scripts/delivery-holds/holds.ts";

const HOUR = 3600 * 1000;
const T0 = Date.parse("2026-12-01T00:00:00Z");
const PERIOD = { since: T0 - HOUR, until: T0 + 1000 * HOUR };
let n = 0;
const d = (pr: number, ticket: number | null, hours: number, title = `t${pr}`): Delivery => ({ sha: (++n).toString(16).padStart(40, "a"), at: T0 + hours * HOUR, title: `#${ticket} — ${title}`, ticket, pr });
const run = (ds: Delivery[], reverts: { sha: string; revertedSha: string }[] = []) => holdsOf(ds, reverts, (sha) => ds.find((x) => x.sha === sha) ?? null, PERIOD);

test("a merge commit and a squash commit give the ticket and the PR", () => {
  assert.deepEqual(parseDelivery("s", 1, "Merge pull request #12 from o/cook/9-github", "\n#9 — Title here\n"), { sha: "s", at: 1, title: "#9 — Title here", ticket: 9, pr: 12 });
  assert.deepEqual(parseDelivery("s", 1, "#9 — Squashed (#13)", ""), { sha: "s", at: 1, title: "#9 — Squashed (#13)", ticket: 9, pr: 13 });
});

test("a delivery named by a `regression of #N` within 48 hours did not hold; at 49 hours it is late, not counted", () => {
  const a = d(1, 10, 0);
  const b = d(2, 11, 47, "Bug (regression of #10)");
  const c = d(3, 12, 100);
  const e = d(4, 13, 149, "Bug (regression of #12)");
  const h = run([a, b, c, e]);
  assert.deepEqual(h.corrected.map((x) => x.delivery.pr), [1]);
  assert.deepEqual(h.late.map((x) => x.delivery.pr), [3]);
  assert.deepEqual(h.didNotHold.map((x) => x.pr), [1]);
});

test("a title that repairs a short sha or `merge of #N` names its delivery", () => {
  const a = { ...d(1, 10, 0), sha: "0123abc89abcdef".padEnd(40, "0") };
  const b = d(2, 20, 5, "Repair main, red on 0123abc");
  const c = d(3, 30, 6);
  const e = d(4, 40, 7, "Repair main: tests fail after merge of #30");
  assert.deepEqual(run([a, b, c, e]).corrected.map((x) => x.delivery.pr), [1, 3]);
});

test("a title that only mentions repairs in its middle repairs nothing", () => {
  assert.equal(run([d(1, 10, 0), d(2, 11, 1, "The quality figures read repairs of #10")]).corrected.length, 0);
});

test("a ticket's second delivery is a retry, not a correction; a revert counts once, even when also corrected", () => {
  const a = d(1, 10, 0);
  const b = d(2, 10, 3, "again (regression of #10)");
  assert.equal(run([a, b]).corrected.length, 0);
  assert.equal(run([a, b]).retries.length, 1);
  const c = d(3, 20, 0);
  const r = d(4, 21, 2, "Revert #20: main is green again");
  const f = d(5, 22, 3, "Repair main after #20");
  const h = run([c, r, f]);
  assert.equal(h.reverted.length, 1);
  assert.equal(h.didNotHold.length, 1);
});

test("a git revert trailer marks the delivery that holds the reverted commit", () => {
  const a = d(1, 10, 0);
  const r = d(2, 11, 90, "Revert it");
  const h = holdsOf([a, r], [{ sha: "x", revertedSha: "y" }], (sha) => (sha === "y" ? a : sha === "x" ? r : null), PERIOD);
  assert.deepEqual(h.reverted.map((x) => [x.delivery.pr, x.by?.pr]), [[1, 2]]);
  assert.match(report(h), /Did not hold: 1/);
  assert.match(report(h), /Uncertain:/);
});

test("it reads a real git history: merge commits, and a revert trailer found without any network", () => {
  const dir = mkdtempSync(join(tmpdir(), "holds-"));
  const git = (...a: string[]) => { const r = spawnSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  git("init", "-q", "-b", "main");
  writeFileSync(join(dir, "f"), "0");
  git("add", "f"); git("commit", "-q", "-m", "init");
  git("checkout", "-q", "-b", "cook/10");
  writeFileSync(join(dir, "f"), "1"); git("commit", "-qam", "work");
  const work = git("rev-parse", "HEAD");
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "cook/10", "-m", "Merge pull request #1 from o/cook/10", "-m", "#10 — The feature");
  git("checkout", "-q", "-b", "cook/11");
  git("revert", "--no-edit", work);
  git("checkout", "-q", "main");
  git("merge", "-q", "--no-ff", "cook/11", "-m", "Merge pull request #2 from o/cook/11", "-m", "#11 — Back out the feature");
  const { deliveries, reverts, deliveryOf } = readHistory(dir);
  assert.deepEqual(deliveries.map((x) => x.pr), [2, 1, null]);
  const h = holdsOf(deliveries, reverts, deliveryOf, { since: 0, until: Date.now() + HOUR });
  assert.deepEqual(h.reverted.map((x) => [x.delivery.pr, x.by?.pr]), [[1, 2]]);
});
