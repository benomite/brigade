import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, triesOf, type Issue, type PullRequest } from "../../src/kitchen/decide.ts";

const issue = (number: number, labels: string[] = [], extra: Partial<Issue> = {}): Issue => ({ number, title: `#${number}`, labels, trusted: true, dependsOn: [], ...extra });
const pr = (n: number, extra: Partial<PullRequest> = {}): PullRequest => ({ number: 1000 + n, issue: n, checks: "success", failing: [], conflicting: false, ...extra });
type Context = Parameters<typeof decide>[2];
const context = (extra: Partial<Context> = {}): Context => ({
  places: 2,
  passPlaces: 2,
  running: { cooks: [], passes: [], manager: false, supervisor: true },
  now: 0,
  lastSupervisor: 0,
  supervisorEveryMs: 15 * 60_000,
  ...extra,
});

test("takes the ready tickets by priority then age, up to the free places", () => {
  const actions = decide([issue(5, ["fire"]), issue(3, ["fire"]), issue(9, ["fire", "prio:0"])], [], context());
  assert.deepEqual(actions.filter((a) => a.kind === "take"), [{ kind: "take", issue: 9 }, { kind: "take", issue: 3 }]);
});

test("never takes a parked, idea, epic, human, untrusted or waiting ticket", () => {
  const issues = [issue(1, ["fire", "parked:chef"]), issue(2, ["fire", "idea"]), issue(3, ["fire", "epic"]), issue(4, ["fire", "human"]), issue(5, ["fire"], { trusted: false }), issue(6, ["fire"], { dependsOn: [7] }), issue(7, ["parked"]), issue(8, ["fire", "waiting"])];
  assert.deepEqual(decide(issues, [], context()).filter((a) => a.kind === "take"), []);
});

test("a full pass does not block a take (#4460)", () => {
  const issues = [issue(1, ["fire", "in-pass"]), issue(2, ["fire", "in-pass"]), issue(3, ["fire"])];
  const actions = decide(issues, [pr(1, { checks: "pending" }), pr(2, { checks: "pending" })], context({ passPlaces: 0 }));
  assert.deepEqual(actions.filter((a) => a.kind === "take"), [{ kind: "take", issue: 3 }]);
});

test("a review that could not start leaves its place to the next ones, an epic's too (#5016, 2)", () => {
  const issues = [issue(1, ["fire", "in-pass"]), issue(2, ["fire", "in-pass"]), issue(3, ["fire", "in-pass"]), issue(7, ["epic", "in-pass"])];
  const prs = [pr(1), pr(2), pr(3), pr(7)];
  const reviewed = (heldReviews: number[]) => decide(issues, prs, context({ running: { cooks: [], passes: [], manager: false, supervisor: true, heldReviews } })).flatMap((a) => (a.kind === "review" ? [a.issue] : []));
  assert.deepEqual(reviewed([]), [1, 2]);
  assert.deepEqual(reviewed([1, 2]), [3, 7]);
  assert.deepEqual(reviewed([1, 2, 7]), [3]);
});

test("a red delivery goes back to a cook without a review, and counts a try", () => {
  const actions = decide([issue(1, ["fire", "in-pass"])], [pr(1, { checks: "failure", failing: ["runtime tests"] })], context());
  assert.deepEqual(actions, [{ kind: "send-back", issue: 1, reason: "the CI is red: runtime tests", counts: true }]);
});

test("a conflicting delivery goes back without counting a try", () => {
  const actions = decide([issue(1, ["fire", "in-pass"])], [pr(1, { conflicting: true })], context());
  assert.deepEqual(actions, [{ kind: "send-back", issue: 1, reason: "its branch conflicts with the base branch", counts: false }]);
});

test("a pull request parked for the chef's merge that starts conflicting goes back to a cook, without counting a try (#4492)", () => {
  const issues = [issue(1, ["fire", "parked:chef", "approved"]), issue(2, ["fire", "parked:chef", "approved"]), issue(3, ["fire", "parked:chef"])];
  const actions = decide(issues, [pr(1, { conflicting: true }), pr(2), pr(3, { conflicting: true })], context());
  assert.deepEqual(actions, [{ kind: "send-back", issue: 1, reason: "its branch conflicts with the base branch", counts: false }]);
});

test("a PR with no check is neither reviewed nor sent back, whatever the pass places; once a check is green it is reviewed (#4821)", () => {
  const issues = [issue(1, ["fire", "in-pass"])];
  assert.deepEqual(decide(issues, [pr(1, { checks: "none" })], context({ passPlaces: 5 })), []);
  assert.deepEqual(decide(issues, [pr(1, { checks: "success" })], context()), [{ kind: "review", issue: 1, pr: 1001 }]);
});

test("a green delivery is reviewed within the pass places; a pending one waits", () => {
  const issues = [issue(1, ["fire", "in-pass"]), issue(2, ["fire", "in-pass"]), issue(3, ["fire", "in-pass"])];
  const actions = decide(issues, [pr(1), pr(2, { checks: "none" }), pr(3, { checks: "pending" })], context({ passPlaces: 1 }));
  assert.deepEqual(actions, [{ kind: "review", issue: 1, pr: 1001 }]);
});

test("a ticket in pass without a pull request, or taken without a cook, goes back on the rail", () => {
  const actions = decide([issue(1, ["fire", "in-pass"]), issue(2, ["fire", "taken"]), issue(3, ["fire", "taken"])], [], context({ places: 1, running: { cooks: [3], passes: [], manager: true, supervisor: true } }));
  assert.deepEqual(actions, [
    { kind: "requeue", issue: 1, reason: "it is in pass with no open pull request" },
    { kind: "requeue", issue: 2, reason: "its cook is gone" },
  ]);
});

test("the manager is called when few tickets are ready, with the top of the uncalibrated backlog", () => {
  const actions = decide([issue(1), issue(2, ["prio:0"]), issue(3, ["idea"])], [], context());
  assert.deepEqual(actions, [{ kind: "manager", issues: [2, 1] }]);
  const busy = decide([issue(1)], [], context({ running: { cooks: [], passes: [], manager: true, supervisor: true } }));
  assert.deepEqual(busy, []);
});

test("the supervisor runs at its period, once at a time", () => {
  const due = context({ now: 15 * 60_000, running: { cooks: [], passes: [], manager: false, supervisor: false } });
  assert.deepEqual(decide([], [], due), [{ kind: "supervisor" }]);
  assert.deepEqual(decide([], [], { ...due, now: 60_000 }), []);
});

test("tries are read from the try:N labels", () => {
  assert.equal(triesOf(["fire", "try:2"]), 2);
  assert.equal(triesOf(["fire"]), 0);
});

test("with nothing to calibrate and a short rail, the manager is called on the top unsplit epic, never a split one (#4700)", () => {
  const unsplit = decide([issue(8, ["epic", "prio:2"]), issue(9, ["epic", "prio:1"]), issue(7, ["epic"], { split: true })], [], context());
  assert.deepEqual(unsplit, [{ kind: "manager", issues: [9] }]);
  assert.deepEqual(decide([issue(7, ["epic"], { split: true })], [], context()), []);
  assert.deepEqual(decide([issue(9, ["epic", "parked:chef"])], [], context()), []);
});

test("an in-pass epic whose PR is red or conflicting gets one child; with a child open, a sound PR with no child goes to the pass, a pending one waits (#4701, #4702)", () => {
  const epic = issue(7, ["epic", "in-pass"], { split: true });
  const child = issue(8, ["fire"], { epic: 7 });
  assert.deepEqual(decide([epic], [pr(7, { checks: "failure", failing: ["tests"] })], context()), [{ kind: "epic-child", epic: 7, reason: "the CI is red: tests" }]);
  assert.deepEqual(decide([epic], [pr(7, { conflicting: true })], context()), [{ kind: "epic-child", epic: 7, reason: "its branch conflicts with main" }]);
  assert.deepEqual(decide([epic, child], [pr(7, { checks: "failure", failing: ["tests"] })], context()), [{ kind: "take", issue: 8 }]);
  assert.deepEqual(decide([epic], [pr(7)], context()), [{ kind: "review", issue: 7, pr: 1007 }]);
  assert.deepEqual(decide([epic, child], [pr(7)], context()), [{ kind: "take", issue: 8 }]);
  assert.deepEqual(decide([epic], [pr(7, { checks: "pending" })], context()), []);
  assert.deepEqual(decide([epic], [pr(7, { checks: "none" })], context()), []);
});

test("a ticket whose delivery waits to be published is neither taken, requeued, nor counted as a cook's place (#4880)", () => {
  const issues = [issue(1, ["fire", "taken"]), issue(2, ["fire"]), issue(3, ["fire"])];
  const actions = decide(issues, [], context({ places: 1, running: { cooks: [], passes: [], manager: false, supervisor: true, publishing: [1, 2] } }));
  assert.deepEqual(actions.filter((a) => a.kind === "take" || a.kind === "requeue"), [{ kind: "take", issue: 3 }]);
});
