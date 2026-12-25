// After a kitchen fix merges and is installed, the reviews that failed for its defect are made again, and a failure that comes back
// reopens the defect with the new failure, never a new ticket nor a question to the chef (#6275).
import assert from "node:assert/strict";
import { basename, join } from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { brigadeRail, builtAt } from "../../src/ticket-store/github/kitchen-defect.ts";
import type { ProofRun } from "../../src/design/proof.ts";
import { readRequest, type ReviewRequest } from "../../src/shared/design/review-file.ts";
import { brigadeRailGh } from "../support/brigade-rail.ts";
import { designKitchen, PNG_HEADER } from "../support/kitchen-scenes.ts";
import { turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";

const TITLE = "Repair the kitchen's proof folder: the tool “capture” of o/r fails on the base with ERR_MODULE_NOT_FOUND";
const MISSING = "it exited with 1: Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'playwright' imported from scripts/capture.ts";
const HOUR = 3_600_000;

test("the version a station runs says when its code was built; out of a package, the kitchen's start stands for it", () => {
  assert.equal(builtAt("0.20261222.235959+gabc1234"), Date.UTC(2026, 11, 22, 23, 59, 59));
  assert.equal(builtAt("0.0.0"), performance.timeOrigin);
});

test("the pass's defect on Brigade's rail: opened once; once closed, reopened with the new failure only when this station runs a version built after it closed, else only named (#6275)", async () => {
  const rail = brigadeRailGh(), version = "0.20261223.120000+gabc1234", at = Date.UTC(2026, 11, 23, 12);
  const file = (body: string) => brigadeRail(rail.gh, "benomite/espace", "benomite/brigade", version).file(TITLE, body);
  assert.equal(await file("first failure"), 100);
  assert.equal(await file("same failure"), 100, "an open one is named, never filed twice");
  assert.deepEqual(rail.tickets.map((one) => [one.number, one.labels]), [[100, ["fire", "prio:0", "kitchen-defect"]]]);
  // Its fix merged after this version was built: the station does not run it yet, so the failure says nothing of the fix.
  rail.close(100, new Date(at + HOUR).toISOString());
  assert.equal(await file("before the install"), 100);
  assert.deepEqual([rail.tickets.length, rail.tickets[0]?.closed, rail.tickets[0]?.comments], [1, true, []], "named, still closed, nothing said, no new ticket");
  // Its fix merged before this version was built: it runs here, and the failure came back.
  rail.close(100, new Date(at - HOUR).toISOString());
  assert.equal(await file("What the tool said: Cannot find package 'playwright'"), 100);
  const [defect] = rail.tickets;
  assert.equal(rail.tickets.length, 1, "the same ticket, never a new one");
  assert.equal(defect?.closed, false, "reopened");
  assert.deepEqual(defect?.labels, ["prio:0", "kitchen-defect", "fire"], "back on the rail, never parked for the chef");
  assert.equal(defect?.comments.length, 1);
  assert.match(defect?.comments[0] as string, /^Reopened by the kitchen: its fix is installed on the station \(version 0\.20261223\.120000\+gabc1234\), and the proof fails again for the same reason\.\n\nWhat the tool said: Cannot find package 'playwright'/);
  assert.equal(await file("again"), 100);
  assert.equal(defect?.comments.length, 1, "reopened once: open, it is only named");
});

// A proof tool that misses a module on the base while `mode.now` is "missing" (the kitchen's own folder failing), and draws `feature.txt` once it is "draws".
function kitchenWithADefect() {
  const mode = { now: "missing" as "missing" | "draws" };
  const proof: ProofRun = async (folder) => {
    if (mode.now === "missing" && basename(folder) === "base") return MISSING;
    const out = join(folder, ".brigade-proof"), file = join(folder, "feature.txt");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "feature.png"), Buffer.concat([PNG_HEADER, existsSync(file) ? readFileSync(file) : Buffer.alloc(0)]));
    return null;
  };
  const k = designKitchen({ design: "chef", proof });
  // The defect was filed before, and its fix merged an hour after this kitchen started: the station does not run it yet.
  const number = k.fake.add(TITLE, ["prio:0", "kitchen-defect"], "The pass cannot make the proofs of o/r.");
  const defect = Object.assign(k.fake.issues.get(number) as FakeIssue, { closed: true, closedAt: new Date(performance.timeOrigin + 3_600_000).toISOString() });
  const requests = () => k.ticket.comments.filter((body) => body.startsWith("The pass approves PR #"));
  const last = () => [...k.ticket.comments].reverse().map(readRequest).find((one) => one?.kind === "review") as ReviewRequest;
  const defects = () => [...k.fake.issues.values()].filter((one) => one.labels.includes("kitchen-defect"));
  const waitsForChef = () => k.ticket.labels.includes("parked:chef") && k.ticket.labels.includes("approved");
  // The card reaches the chef, is tried once more at once (its tool fails on the base, #6126), and waits without screens.
  const settled = () => turnsUntil(() => requests().length === 2 && waitsForChef(), k.kitchen.turn, 5);
  const backToThePass = () => k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length;
  // The station installs the fix: the kitchen restarts on a version built after the defect closed.
  const install = () => (defect.closedAt = new Date(performance.timeOrigin - 3_600_000).toISOString(), k.restart());
  return { k, mode, defect, requests, last, defects, settled, backToThePass, install };
}

test("a review that failed for a kitchen defect is made again once the defect is closed and its fix installed on the station, with no gesture: the chef gets its screens (#6275)", async () => {
  const { k, mode, defect, requests, last, defects, settled, backToThePass, install } = kitchenWithADefect();
  await settled();
  assert.equal(last().images, "none", k.lines.join("\n"));
  assert.match(requests()[0] as string, new RegExp(`its screens wait for benomite/brigade#${defect.number}: `), "the card names the defect it waits for");
  assert.deepEqual([defects().length, defect.closed, defect.comments], [1, true, []], "a fix not installed here is not reopened, and no new ticket is filed");
  mode.now = "draws";
  const before = backToThePass(), again = install();
  await turnsUntil(() => k.fake.prs[0]?.merged === true, again.turn, 5);
  assert.equal(requests().length, 2, "its screens made, it is merged with a look mark, not asked again");
  assert.ok(k.ticket.labels.includes("look:chef"));
  assert.equal(backToThePass(), before + 1, k.lines.join("\n"));
  assert.deepEqual([defects().length, defect.closed], [1, true], "the fix worked: the defect stays closed");
});

test("a review made again after its kitchen defect's fix is installed that fails the same way reopens that defect with the new failure: no new ticket, never parked for the chef (#6275)", async () => {
  const { k, defect, requests, defects, settled, backToThePass, install } = kitchenWithADefect();
  await settled();
  const before = backToThePass(), again = install();
  await turnsUntil(() => !defect.closed, again.turn, 5);
  assert.equal(backToThePass(), before + 1, k.lines.join("\n"));
  assert.equal(defects().length, 1, "the same ticket, never a new one");
  assert.ok(defect.labels.includes("fire"), "back on the rail");
  assert.ok(!defect.labels.includes("parked:chef") && !defect.labels.includes("parked"), "never parked");
  assert.equal(defect.comments.length, 1);
  assert.match(defect.comments[0] as string, /^Reopened by the kitchen: its fix is installed on the station \(version [^)]+\), and the proof fails again for the same reason\..*Cannot find package 'playwright'/s, "with the new failure");
  await turnsUntil(() => requests().length === 3, again.turn, 5);
  assert.match(requests()[2] as string, new RegExp(`its screens wait for benomite/brigade#${defect.number}: `), "the card names the reopened defect");
  for (const one of k.fake.issues.values()) assert.ok(!one.comments.some((body) => /^Parked for the chef/.test(body)), `#${one.number} asks the chef nothing`);
});
