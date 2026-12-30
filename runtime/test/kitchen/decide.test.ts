import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, silent, triesOf, type Issue, type PullRequest } from "../../src/kitchen/decide.ts";
import { epicPlaces } from "../../src/epics/index.ts";
import { idleLog, readyReasons, waitingLog } from "../../src/kitchen/waiting-log.ts";

const issue = (number: number, labels: string[] = [], extra: Partial<Issue> = {}): Issue => ({ number, title: `#${number}`, labels, trusted: true, dependsOn: [], ...extra });
const pr = (n: number, extra: Partial<PullRequest> = {}): PullRequest => ({ number: 1000 + n, issue: n, checks: "success", failing: [], conflicting: false, ...extra });
type Context = Parameters<typeof decide>[2];
const context = (extra: Partial<Context> = {}): Context => ({
  places: 2,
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
  const actions = decide(issues, [pr(1, { checks: "pending" }), pr(2, { checks: "pending" })], context());
  assert.deepEqual(actions.filter((a) => a.kind === "take"), [{ kind: "take", issue: 3 }]);
});

test("a review that could not start leaves its place to the next ones, an epic's too (#5016, 2)", () => {
  const issues = [issue(1, ["fire", "in-pass"]), issue(2, ["fire", "in-pass"]), issue(3, ["fire", "in-pass"]), issue(7, ["epic", "in-pass"])];
  const prs = [pr(1), pr(2), pr(3), pr(7)];
  const reviewed = (heldReviews: number[]) => decide(issues, prs, context({ running: { cooks: [], passes: [], manager: false, supervisor: true, heldReviews } })).flatMap((a) => (a.kind === "review" ? [a.issue] : []));
  assert.deepEqual(reviewed([]), [1, 2, 3, 7]);
  assert.deepEqual(reviewed([1, 2]), [3, 7]);
  assert.deepEqual(reviewed([1, 2, 7]), [3]);
});

test("two in-pass tickets with green, conflict-free PRs and no pass running are both reviewed at once, the repair of main first, whatever else waits on it (#6183)", () => {
  const issues = [issue(6100, ["fire", "prio:0", "in-pass"]), issue(6150, ["fire", "in-pass"]), issue(6101, ["fire"], { dependsOn: [6100] }), issue(6102, ["fire"], { dependsOn: [6100] })];
  const actions = decide(issues, [pr(6100), pr(6150)], context({ now: 10 * 3_600_000, lastSupervisor: 10 * 3_600_000, running: { cooks: [], passes: [], manager: false, supervisor: false } }));
  assert.deepEqual(actions.filter((a) => a.kind === "review").map((a) => (a as { issue: number }).issue), [6100, 6150]);
});

test("a red delivery goes back to a cook without a review, and counts a try", () => {
  const actions = decide([issue(1, ["fire", "in-pass"])], [pr(1, { checks: "failure", failing: ["runtime tests"] })], context());
  assert.deepEqual(actions, [{ kind: "send-back", issue: 1, reason: "the CI is red: runtime tests", counts: true }]);
});

test("a red CI no comment followed for 5 minutes is silent: it goes back with no more waiting; a word since, or a red under 5 minutes, is not (#6139)", () => {
  const red = pr(1, { checks: "failure", failing: ["tests runtime", "gates"], redAt: 1_000 });
  const quiet = (saidAt: number | undefined, now: number) => silent(issue(1, ["fire", "in-pass"], { saidAt }), red, now);
  assert.deepEqual([quiet(undefined, 1_000 + 5 * 60_000), quiet(500, 1_000 + 5 * 60_000)], [true, true]);
  assert.deepEqual([quiet(2_000, 1_000 + 60 * 60_000), quiet(undefined, 1_000 + 5 * 60_000 - 1)], [false, false]);
  assert.equal(silent(issue(1, ["fire", "in-pass"]), pr(1, { checks: "failure", failing: ["tests"] }), 1e12), false); // no time read: as before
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
  assert.deepEqual(decide(issues, [pr(1, { checks: "none" })], context()), []);
  assert.deepEqual(decide(issues, [pr(1, { checks: "success" })], context()), [{ kind: "review", issue: 1, pr: 1001 }]);
});

test("an in-pass ticket with a green, conflict-free PR is reviewed whatever parked label it carries, with no agent running (#6185)", () => {
  for (const label of ["parked:chef", "parked", "parked:supervisor", "waiting", "blocked-on-human"]) {
    assert.deepEqual(decide([issue(1, ["fire", "in-pass", label])], [pr(1)], context({ running: { cooks: [], passes: [], manager: false, supervisor: false } })).filter((a) => a.kind === "review"), [{ kind: "review", issue: 1, pr: 1001 }], label);
  }
});

test("a green delivery is reviewed within the pass places; a pending one waits", () => {
  const issues = [issue(1, ["fire", "in-pass"]), issue(2, ["fire", "in-pass"]), issue(3, ["fire", "in-pass"])];
  const actions = decide(issues, [pr(1), pr(2, { checks: "none" }), pr(3, { checks: "pending" })], context());
  assert.deepEqual(actions, [{ kind: "review", issue: 1, pr: 1001 }]);
});

test("a ticket a merged delivery served, still open, is never taken, reviewed, requeued or given to the manager again (#6578)", () => {
  const issues = [issue(1, ["fire"]), issue(2, ["fire", "in-pass"]), issue(3, ["fire", "taken"]), issue(4), issue(5, ["fire"])];
  const actions = decide(issues, [pr(2)], context({ places: 4, served: new Set([1, 2, 3, 4]), running: { cooks: [], passes: [], manager: false, supervisor: true } }));
  assert.deepEqual(actions, [{ kind: "take", issue: 5 }]);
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
  // The split #7 is prio:0: it holds its own group's place (#5167), not that of #8 and #9.
  const unsplit = decide([issue(8, ["epic", "prio:2"]), issue(9, ["epic", "prio:1"]), issue(7, ["epic", "prio:0"], { split: true })], [], context());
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

// One epic at a time, plus one prio:0 epic (#5020).
const takes = (actions: ReturnType<typeof decide>) => actions.flatMap((a) => (a.kind === "take" ? [a.issue] : [])).sort((a, b) => a - b);
const child = (number: number, epic: number, labels: string[] = ["fire"], extra: Partial<Issue> = {}) => issue(number, labels, { epic, ...extra });

test("new tickets come from two epics at most: the first ordinary one and the first prio:0 one, by priority then age; a ticket with no epic is not affected (#5020, 1)", () => {
  const issues = [
    issue(20, ["epic", "prio:2"], { split: true }), child(21, 20), child(22, 20),
    issue(10, ["epic", "prio:2"], { split: true }), child(11, 10), child(12, 10),
    issue(30, ["epic", "prio:1"], { split: true }), child(31, 30),
    issue(40, ["epic", "prio:0"], { split: true }), child(41, 40),
    issue(50, ["epic", "prio:0"], { split: true }), child(51, 50),
    issue(60, ["fire", "prio:3"]),
  ];
  assert.deepEqual(takes(decide(issues, [], context({ places: 10 }))), [31, 41, 60]);
  assert.deepEqual(takes(decide(issues.filter((one) => one.number !== 30 && one.number !== 31), [], context({ places: 10 }))), [11, 12, 41, 60]);
});

test("an epic already started keeps its place before a higher priority one, until it is closed or parked (#5020, 1)", () => {
  const started = [issue(20, ["epic", "prio:3"], { split: true }), child(21, 20, ["fire", "taken"]), child(22, 20)];
  const next = [issue(10, ["epic", "prio:1"], { split: true }), child(11, 10)];
  const running = { cooks: [21], passes: [], manager: false, supervisor: true };
  assert.deepEqual(takes(decide([...next, ...started], [], context({ places: 4, running }))), [22]);
  // A child under way through its open pull request keeps the place too.
  const sentBack = [issue(20, ["epic", "prio:3"], { split: true }), child(21, 20), child(22, 20)];
  assert.deepEqual(takes(decide([...next, ...sentBack], [pr(21)], context({ places: 4 }))), [21, 22]);
  // Between two children (21 merged and closed, 22 only ready), it keeps its place before a higher-priority epic with a child in pass.
  const between = [issue(20, ["epic", "prio:3"], { split: true, children: [21, 22] }), child(22, 20)];
  const inPass = [issue(10, ["epic", "prio:1"], { split: true, children: [11, 12] }), child(11, 10, ["fire", "in-pass"]), child(12, 10)];
  assert.deepEqual(takes(decide([...inPass, ...between], [pr(11)], context({ places: 4 }))), [22]);
  assert.deepEqual(takes(decide([...next, ...between], [], context({ places: 4 }))), [22]);
  // Parked, the epic leaves its place; closed, it is no longer read.
  const parked = [issue(20, ["epic", "prio:3", "parked:chef"], { split: true }), child(21, 20, ["fire", "taken"]), child(22, 20)];
  assert.deepEqual(takes(decide([...next, ...parked], [], context({ places: 4, running }))), [11]);
  assert.deepEqual(takes(decide([...next, child(21, 20, ["fire", "taken"]), child(22, 20)], [], context({ places: 4, running }))), [11, 22]);
});

test("children already being cooked or at the pass finish, whatever the place of their epic (#5020, 1)", () => {
  const issues = [
    issue(10, ["epic", "prio:1"], { split: true }), child(11, 10, ["fire", "taken"]), child(12, 10),
    // Epic 20 has no place: its child in pass is judged, its cook keeps its ticket, a child sent back with its pull request is cooked again; 24 waits.
    issue(20, ["epic", "prio:2"], { split: true }), child(21, 20, ["fire", "in-pass"]), child(22, 20, ["fire", "taken"]), child(23, 20), child(24, 20),
  ];
  const actions = decide(issues, [pr(21), pr(23)], context({ places: 4, running: { cooks: [11, 22], passes: [], manager: false, supervisor: true } }));
  assert.deepEqual(actions, [{ kind: "review", issue: 21, pr: 1021 }, { kind: "take", issue: 12 }, { kind: "take", issue: 23 }]);
});

// The kitchen's waiting log for a state, line by line.
const waitsOf = (issues: Issue[], prs: PullRequest[] = []) => {
  const lines: string[] = [];
  waitingLog((line) => lines.push(line))(issues, prs);
  return lines;
};

test("an epic keeps its place until it is closed or parked, even when its open children all wait or none is open (#5167, 2)", () => {
  const next = [issue(30, ["epic", "prio:2"], { split: true }), child(31, 30)];
  const waiting = [issue(10, ["epic", "prio:1"], { split: true }), child(11, 10, ["fire", "parked:chef"]), child(12, 10, ["fire", "human"]), child(13, 10, ["fire"], { dependsOn: [99] }), child(14, 10, ["fire"], { dependsOn: [11] }), child(15, 10, ["fire"], { dependsOn: [16] }), issue(16, ["parked"]), issue(99, ["human"])];
  assert.deepEqual(takes(decide([...waiting, ...next], [], context({ places: 4 }))), []);
  assert.deepEqual(waitsOf([...waiting, ...next]), ["#13 is ready but waits for #99", "#14 is ready but waits for #11", "#15 is ready but waits for #16", "#31 is ready but waits for epic #10"]);
  // Its final pull request open and no child left, it keeps it too; a child that fixes that pull request starts.
  const final = [issue(10, ["epic", "prio:1", "in-pass"], { split: true, children: [11] }), ...next];
  assert.deepEqual(takes(decide(final, [pr(10, { checks: "pending" })], context({ places: 4 }))), []);
  assert.deepEqual(takes(decide([...final, child(15, 10)], [pr(10, { conflicting: true })], context({ places: 4 }))), [15]);
  // Its final pull request open, it comes before an older epic whose work is under way, which finishes its started work.
  const older = [issue(5, ["epic", "prio:1"], { split: true }), child(6, 5, ["fire", "taken"]), child(7, 5)];
  const fixing = [issue(10, ["epic", "prio:1", "in-pass"], { split: true }), child(15, 10)];
  assert.deepEqual(takes(decide([...older, ...fixing], [pr(10, { conflicting: true })], context({ places: 4, running: { cooks: [6], passes: [], manager: false, supervisor: true } }))), [15]);
  // Parked, it leaves the place.
  assert.deepEqual(takes(decide([issue(10, ["epic", "prio:1", "parked"], { split: true }), child(15, 10), ...next], [], context({ places: 4 }))), [31]);
});

test("two epics never wait for each other: a ticket of another epic that a child of the holder waits for starts (#5167, 2)", () => {
  // 10 holds the place; its child 11 waits for 21, a child of 20; 21 waits for 22. Both start; 23 waits for 10.
  const issues = [
    issue(10, ["epic", "prio:1"], { split: true }), child(11, 10, ["fire"], { dependsOn: [21] }), child(12, 10, ["fire", "taken"]),
    issue(20, ["epic", "prio:2"], { split: true }), child(21, 20, ["fire"], { dependsOn: [22] }), child(22, 20), child(23, 20),
  ];
  const running = { cooks: [12], passes: [], manager: false, supervisor: true };
  assert.deepEqual(takes(decide(issues, [], context({ places: 4, running }))), [22]);
  assert.deepEqual(waitsOf(issues), ["#11 is ready but waits for #21", "#21 is ready but waits for #22", "#23 is ready but waits for epic #10"]);
  // A child that waits for a whole epic: every child of that epic starts.
  const onEpic = issues.map((one) => (one.number === 11 ? child(11, 10, ["fire"], { dependsOn: [20] }) : one.number === 21 ? child(21, 20) : one));
  assert.deepEqual(takes(decide(onEpic, [], context({ places: 4, running }))), [21, 22, 23]);
  assert.deepEqual(waitsOf(onEpic), ["#11 is ready but waits for #20"]);
});

// 1 December 2026: #5078 merged, the final pull requests of epics #4995 (prio:0) and #4902 (prio:1), approved and waiting
// for the chef's merge, conflict with main; #5080 and #5081 fix them, and must not wait for their own epics (#5082).
const awaitingMerge = (labels: string[] = ["parked:chef", "approved"]) => [
  issue(4995, ["epic", "prio:0", ...labels], { split: true, children: [4996] }), child(5080, 4995, ["fire", "prio:0"]),
  issue(4902, ["epic", "prio:1", ...labels], { split: true, children: [4903] }), child(5081, 4902, ["fire", "prio:1"]),
  issue(4931, ["epic", "prio:2"], { split: true }), child(4932, 4931), child(4933, 4931),
];
const conflicting = [pr(4995, { conflicting: true }), pr(4902, { conflicting: true })];
const waitLines = (issues: Issue[]) => {
  const lines: string[] = [];
  waitingLog((line) => lines.push(line))(issues, conflicting);
  return lines;
};

test("an epic waiting for the chef's merge takes its group's place, so the ticket that fixes its conflict starts (#5082, 1, 3)", () => {
  const issues = awaitingMerge();
  assert.deepEqual(takes(decide(issues, conflicting, context({ places: 10 }))), [5080, 5081]);
  // One epic per group: the other ordinary epic waits for #4902, and no ticket waits for its own epic.
  assert.deepEqual(waitLines(issues), ["#4932 is ready but waits for epic #4902", "#4933 is ready but waits for epic #4902"]);
  // Once the fix is taken, the epic keeps its place until it is merged.
  const taken = issues.map((one) => (one.number === 5081 ? child(5081, 4902, ["fire", "prio:1", "taken"]) : one));
  assert.deepEqual(takes(decide(taken, conflicting, context({ places: 10, running: { cooks: [5081], passes: [], manager: false, supervisor: true } }))), [5080]);
});

// #5796 has a closed child (5970), so it ranks ahead of #5761: without the repair it holds the place and #5954 waits.
test("an epic whose open children all depend on an epic waiting only for the chef holds no place: the next epic's child starts (#6000)", () => {
  const issues = [
    issue(5795, ["epic", "prio:1", "parked:chef", "approved"], { split: true, children: [5800] }),
    issue(5796, ["epic", "prio:1"], { split: true, children: [5970] }), child(5981, 5796, ["fire", "prio:1"], { dependsOn: [5795] }), child(5984, 5796, ["fire", "prio:1"], { dependsOn: [5981] }),
    issue(5761, ["epic", "prio:1"], { split: true }), child(5954, 5761, ["fire", "prio:1"]),
  ];
  const mergeable = [pr(5795, { number: 5972 })];
  assert.deepEqual(takes(decide(issues, mergeable, context({ places: 4 }))), [5954]);
  assert.deepEqual(waitsOf(issues, mergeable).filter((line) => line.startsWith("#5954")), []);
});

test("an epic approved and waiting only for the chef holds no place: the next epic's tickets start, and it is merged when the chef answers (#5888)", () => {
  const issues = [
    issue(5759, ["epic", "prio:1", "parked:chef", "approved"], { split: true, children: [5760] }),
    issue(5761, ["epic", "prio:1"], { split: true }), child(5878, 5761, ["fire", "prio:1"]),
  ];
  const mergeable = [pr(5759, { number: 5852 })];
  assert.deepEqual(takes(decide(issues, mergeable, context({ places: 4 }))), [5878]);
  assert.deepEqual(waitsOf(issues, mergeable), []);
  // The chef answers: no longer parked, the approved epic is merged by a take.
  const answered = issues.map((one) => (one.number === 5759 ? issue(5759, ["epic", "prio:1", "approved"], { split: true, children: [5760] }) : one));
  assert.deepEqual(takes(decide(answered, mergeable, context({ places: 4 }))).includes(5759), true);
});

test("an epic whose every ticket left waits for a human holds no place: the next epic of its group is split and cooked, and it resumes when the human answers (#6497)", () => {
  for (const waiting of [["fire", "parked:chef"], ["fire", "parked:chef", "approved"], ["human"], ["fire", "human"]]) {
    const held = (labels: string[]) => [issue(6394, ["epic", "prio:1"], { split: true, children: [6408, 6409] }), child(6409, 6394, labels)];
    assert.deepEqual(decide([...held(waiting), issue(6395, ["epic", "prio:1"])], [], context({ places: 4 })), [{ kind: "manager", issues: [6395] }], waiting.join(" "));
    const next = [issue(6395, ["epic", "prio:1"], { split: true, children: [6500] }), child(6500, 6395, ["fire", "prio:1"])];
    assert.deepEqual(takes(decide([...held(waiting), ...next], [], context({ places: 4 }))), [6500], waiting.join(" "));
    assert.deepEqual(waitsOf([...held(waiting), ...next]), [], waiting.join(" "));
    assert.deepEqual(takes(decide([...held(["fire", "prio:1"]), ...next], [], context({ places: 4 }))), [6409], waiting.join(" "));
  }
});

test("an epic whose open tickets all wait for the chef, some through tickets parked for the chef, holds no place; it holds it again once one is not parked (#6511)", () => {
  const epics = (a1: string[]) => [
    issue(10, ["epic", "prio:1"], { split: true, children: [11, 12, 13] }), child(11, 10, a1), child(12, 10, ["fire", "parked:chef"]), child(13, 10, ["fire"], { dependsOn: [11, 12] }),
    issue(20, ["epic", "prio:1"], { split: true, children: [21] }), child(21, 20, ["fire"]),
  ];
  const places = (a1: string[]) => epicPlaces(epics(a1), []);
  assert.deepEqual(places(["fire", "parked:chef"]).holders.map((one) => one.number), [20]);
  assert.deepEqual([...places(["fire", "parked:chef"]).waits.keys()], []);
  assert.deepEqual(places(["fire"]).holders.map((one) => one.number), [10]);
  assert.deepEqual([...places(["fire"]).waits.keys()], [21]);
});

test("an epic parked, or parked for the chef but not approved, still holds no place (#5082, 2)", () => {
  for (const labels of [["parked"], ["parked:chef"], ["parked", "approved"]]) {
    const issues = awaitingMerge(labels);
    assert.deepEqual(takes(decide(issues, conflicting, context({ places: 10 }))), [4932, 4933, 5080], labels.join(" "));
    assert.deepEqual(waitLines(issues), ["#5081 is ready but waits for epic #4931"], labels.join(" "));
  }
});

test("a child opened on a parked epic starts and does not wait for the parked epic's place (#6702)", () => {
  const issues = [issue(6652, ["epic", "prio:1", "parked"], { split: true, children: [6701] }), child(6701, 6652, ["fire"])];
  assert.deepEqual(takes(decide(issues, [], context({ places: 4 }))), [6701]);
  assert.deepEqual(waitLines(issues), []);
});

test("the manager splits a new epic only when its group's place is free (#5020, 1)", () => {
  const holder = [issue(10, ["epic", "prio:2"], { split: true }), child(11, 10, ["fire", "taken"])];
  const running = { cooks: [11], passes: [], manager: false, supervisor: true };
  assert.deepEqual(decide([...holder, issue(5, ["epic", "prio:1"])], [], context({ places: 1, running })), []);
  assert.deepEqual(decide([...holder, issue(5, ["epic", "prio:1"]), issue(6, ["epic", "prio:0"])], [], context({ places: 1, running })), [{ kind: "manager", issues: [6] }]);
  // An epic whose only child is parked still holds its place (#5167); parked itself, it frees it.
  assert.deepEqual(decide([issue(10, ["epic", "prio:2"], { split: true }), child(11, 10, ["fire", "parked"]), issue(5, ["epic", "prio:1"])], [], context({ places: 1 })), []);
  assert.deepEqual(decide([issue(10, ["epic", "prio:2", "parked"], { split: true }), child(11, 10), issue(5, ["epic", "prio:1"])], [], context({ places: 1 })), [{ kind: "take", issue: 11 }, { kind: "manager", issues: [5] }]);
});

// lectore, 24 December 2026 at 10:30 UTC: epic #57's final pull request is at the pass with no child left, beside #131; four
// epics wait unsplit, set aside by the kitchen (`fire` removed). Nothing is ready, no cook works (#6327).
const christmasEve = (more: Issue[] = []) => [
  issue(57, ["epic", "prio:1", "in-pass"], { split: true, children: [58, 59] }), issue(131, ["prio:2", "in-pass"]),
  issue(133, ["epic", "prio:1"]), issue(135, ["epic", "prio:1"]), issue(136, ["epic", "prio:2"]), issue(137, ["epic", "prio:2"]),
  ...more,
];
const christmasPrs = [pr(57, { checks: "pending" }), pr(131, { checks: "pending" })];

test("with an empty rail and an epic only at the pass, the manager splits the top unsplit epic, whose children then wait for that epic; one split ahead at most (#6327)", () => {
  const manager = (issues: Issue[], prs = christmasPrs) => decide(issues, prs, context({ places: 4 })).filter((a) => a.kind === "manager");
  assert.deepEqual(manager(christmasEve()), [{ kind: "manager", issues: [133] }]);
  // Split, #133 holds no place while #57 is at the pass: its children wait for #57, and no second epic is split ahead.
  const split = christmasEve([child(140, 133, ["fire", "prio:1"]), child(141, 133, ["fire", "prio:1"])]).map((one) => (one.number === 133 ? issue(133, ["epic", "prio:1"], { split: true, children: [140, 141] }) : one));
  assert.deepEqual(takes(decide(split, christmasPrs, context({ places: 4 }))), []);
  assert.deepEqual(manager(split), []);
  assert.deepEqual(waitsOf(split, christmasPrs), ["#140 is ready but waits for epic #57", "#141 is ready but waits for epic #57"]);
  // #57 merged and closed: #133's children are taken.
  assert.deepEqual(takes(decide(split.filter((one) => one.number !== 57), christmasPrs.slice(1), context({ places: 4 }))), [140, 141]);
  // #57 sent back with a child to fix it: cooked again, it holds the place, and no epic is split.
  assert.deepEqual(manager(christmasEve([child(60, 57, ["fire", "prio:1"])])), []);
  // A prio:0 epic at the pass leaves the ordinary group's place alone, as before.
  assert.deepEqual(manager([issue(57, ["epic", "prio:0", "in-pass"], { split: true }), issue(10, ["epic", "prio:1"], { split: true }), child(11, 10, ["fire", "taken"]), issue(133, ["epic", "prio:1"])], [pr(57)]), []);
});

// lectore, 24 December 2026 at 11:10 UTC: #133 (parent space and learning) is split and cooked; #135 (the post office square in
// 3D) writes other folders, yet waits unsplit; #136 and #137 (prio:2, the world) wait behind it (#6333).
const PARENT = ["scenes/parent", "scripts/learning", "scripts/exercises", "data"], WORLD = ["scenes/world", "shaders", "assets"];
const lectore = (more: Issue[] = [], zones: string[] | null = PARENT) => [
  issue(133, ["epic", "prio:1"], { split: true, children: [140, 141], zones: zones ?? undefined }), child(140, 133, ["fire", "prio:1", "taken"]), child(141, 133, ["fire", "prio:1"]),
  issue(135, ["epic", "prio:1"], { zones: WORLD }), issue(136, ["epic", "prio:2"], { zones: ["scenes/world/post-office"] }), issue(137, ["epic", "prio:2"]),
  ...more,
];

test("lectore: the manager splits an epic whose zones cross none of the cooked epics', whose children then cook beside the other's; one that crosses waits for the epic it crosses (#6333)", () => {
  const running = { cooks: [140], passes: [], manager: false, supervisor: true };
  const manager = (issues: Issue[]) => decide(issues, [], context({ places: 4, running })).filter((a) => a.kind === "manager");
  assert.deepEqual(manager(lectore()), [{ kind: "manager", issues: [135] }]);
  // #133 split before its zones were known: it may write anywhere, so #135 waits for it, as before.
  assert.deepEqual(manager(lectore([], null)), []);
  // #135 split: its children are taken beside #133's, three free places for three tickets.
  const split = lectore([child(150, 135, ["fire", "prio:1"]), child(151, 135, ["fire", "prio:1"])]).map((one) => (one.number === 135 ? issue(135, ["epic", "prio:1"], { split: true, children: [150, 151], zones: WORLD }) : one));
  assert.deepEqual(takes(decide(split, [], context({ places: 4, running }))), [141, 150, 151]);
  assert.deepEqual(waitsOf(split), []);
  // #136 writes in #135's world: never asked. #137 has no `Zones:` line: asked once, its split says its zones.
  assert.deepEqual(manager(split), [{ kind: "manager", issues: [137] }]);
  const touchesAll = split.map((one) => (one.number === 137 ? { ...one, zones: ["."] } : one));
  assert.deepEqual(manager(touchesAll), []);
  // Split all the same (say, before #6333), #136 cooks after #135, the epic it crosses, not after #133.
  const crossing = touchesAll.map((one) => (one.number === 136 ? { ...one, split: true, children: [160] } : one));
  assert.deepEqual(waitsOf([...crossing, child(160, 136, ["fire", "prio:2"])]), ["#160 is ready but waits for epic #135"]);
  // Zones are folders: `scenes` crosses `scenes/parent`, so #135 is not asked and #136, crossing no cooked epic, is; `scenes/worlds` does not cross `scenes/world`.
  assert.deepEqual(manager(lectore().map((one) => (one.number === 135 ? { ...one, zones: ["scenes"] } : one))), [{ kind: "manager", issues: [136] }]);
  assert.deepEqual(manager(split.map((one) => (one.number === 136 ? { ...one, zones: ["scenes/worlds"] } : one))), [{ kind: "manager", issues: [136] }]);
});

// 1 December 2026 at 16:14 UTC: three prio:1 epics open at once, each split from a lone ticket. The final pull request of
// #5106 (#5159) conflicts with main and #5163 fixes it; #5108 merges main (#5161), #5130 cooks #5154 and merges main (#5158).
// #3527 is parked.
const firstDecember = (extra: Issue[] = []) => [
  issue(3527, ["epic", "prio:1", "parked"], { split: true }),
  issue(5106, ["epic", "prio:1", "in-pass", "try:1"], { split: true, children: [5123, 5124] }), child(5163, 5106, ["fire", "prio:1"]),
  issue(5108, ["epic", "prio:1"], { split: true, children: [5125, 5126, 5127] }), child(5161, 5108, ["fire", "prio:1"]),
  issue(5130, ["epic", "prio:1"], { split: true, children: [5135, 5136] }), child(5154, 5130, ["fire", "prio:1", "taken"]), child(5158, 5130, ["fire", "prio:1"]),
  ...extra,
];
const finalPr = pr(5106, { number: 5159, conflicting: true }), childPr = pr(5154, { checks: "pending" });
const firstDecemberPrs = [finalPr, childPr];

test("the state of 1 December 2026: #5106, whose final pull request is open, keeps the place, the ticket that fixes it starts, and the others finish one at a time (#5167, 2, 3, 4)", () => {
  const running = { cooks: [5154], passes: [], manager: false, supervisor: true };
  const actions = decide(firstDecember(), firstDecemberPrs, context({ places: 4, running }));
  assert.deepEqual(takes(actions), [5163]);
  assert.deepEqual(actions.filter((a) => a.kind !== "take"), [], "#5154 keeps its cook, no epic is closed, split again or asked of the manager");
  assert.deepEqual(waitsOf(firstDecember(), firstDecemberPrs), ["#5161 is ready but waits for epic #5106", "#5158 is ready but waits for epic #5106"]);
  // Before #5163 opened (15:39 to 16:02), #5106 had no open child: it kept the place all the same, and #5161 waited.
  const before = firstDecember().filter((one) => one.number !== 5163);
  assert.deepEqual(takes(decide(before, [pr(5106, { number: 5159, checks: "pending" }), childPr], context({ places: 4, running }))), []);
  // #5106 merged and closed: the place goes to the older #5108, and #5130's cook finishes #5154; then #5130 has it.
  const after = before.filter((one) => one.number !== 5106);
  assert.deepEqual(takes(decide(after, [childPr], context({ places: 4, running }))), [5161]);
  assert.deepEqual(takes(decide(after.filter((one) => one.epic !== 5108 && one.number !== 5108), [childPr], context({ places: 4, running }))), [5158]);
  // The same state read again, or listed in another order, gives the same places.
  assert.deepEqual(decide([...firstDecember()].reverse(), firstDecemberPrs, context({ places: 4, running })), actions);
});

test("a ticket that waits to be split is not asked of the manager while its group's place is taken, then first once it is free (#5167, 1)", () => {
  // #5108, a lone ticket the manager wanted to split while #5106 was open, waits labelled `epic`, not split.
  const waiting = issue(5108, ["epic", "prio:1"]);
  const fresh = issue(5200, ["prio:1"]);
  const turn = context({ places: 2, running: { cooks: [5154], passes: [], manager: false, supervisor: true } });
  const manager = (actions: ReturnType<typeof decide>) => actions.filter((a) => a.kind === "manager");
  const open = firstDecember().filter((one) => one.number !== 5108 && one.epic !== 5108).concat(waiting, fresh);
  assert.deepEqual(manager(decide(open, firstDecemberPrs, turn)), [{ kind: "manager", issues: [5200] }]);
  assert.deepEqual(manager(decide(open.filter((one) => one !== fresh), firstDecemberPrs, turn)), [], "never asked each turn while it waits");
  // A prio:0 epic keeps its own place: one waiting to be split there is asked at once.
  assert.deepEqual(manager(decide([...firstDecember(), issue(5201, ["epic", "prio:0"])], firstDecemberPrs, turn)), [{ kind: "manager", issues: [5201] }]);
  // Every prio:1 epic closed or parked: it is asked first, before the tickets to calibrate.
  assert.deepEqual(decide([issue(3527, ["epic", "prio:1", "parked"], { split: true }), waiting, fresh], [], context({ places: 1 })), [{ kind: "manager", issues: [5108, 5200] }]);
});

test("a restarted kitchen reads the same state and gives the epics the same places, whatever order GitHub lists the tickets in (#5020, 4)", () => {
  const issues = [
    issue(10, ["epic", "prio:1"], { split: true }), child(11, 10), child(12, 10),
    issue(20, ["epic", "prio:2"], { split: true }), child(21, 20, ["fire", "taken"]), child(22, 20), child(23, 20),
    issue(30, ["epic", "prio:0"], { split: true }), child(31, 30),
    issue(40, ["epic", "prio:0"], { split: true }), child(41, 40, ["fire", "in-pass"]), child(42, 40),
    // As started as 20, at the same priority, but younger: 20 keeps the place.
    issue(50, ["epic", "prio:2"], { split: true }), child(51, 50, ["fire", "taken"]), child(52, 50),
  ];
  const prs = [pr(41, { checks: "pending" })];
  const turn = context({ places: 5, running: { cooks: [21, 51], passes: [], manager: false, supervisor: true } });
  const first = decide(issues, prs, turn);
  assert.deepEqual(takes(first), [22, 23, 42]);
  assert.deepEqual(decide(issues, prs, turn), first);
  assert.deepEqual(decide([...issues].reverse(), prs, turn), first);
  assert.deepEqual(decide([...issues.slice(5), ...issues.slice(0, 5)], [...prs], turn), first);
});

test("the state of 30 November 2026: seven epics cooked at once, 17 open pull requests, four cooks; new takes come from two epics only (#5020, 4)", () => {
  // Seven epics (five split from bugs), one at prio:0; each has children in pass (17 pull requests), four are taken, the rest are ready.
  const epics = [4931, 4940, 4950, 4960, 4970, 4980, 4990];
  const issues: Issue[] = [], prs: PullRequest[] = [];
  epics.forEach((epic, e) => {
    issues.push(issue(epic, ["epic", e === 4 ? "prio:0" : `prio:${1 + (e % 3)}`], { split: true }));
    for (let c = 1; c <= 5; c++) {
      const n = epic + c, inPass = c <= (e < 3 ? 3 : 2), taken = !inPass && c === 3 + (e < 3 ? 1 : 0) && e < 4;
      issues.push(child(n, epic, ["fire", ...(inPass ? ["in-pass"] : taken ? ["taken"] : [])]));
      if (inPass) prs.push(pr(n, { checks: "pending" }));
    }
  });
  issues.push(issue(5000, ["fire", "prio:2"]));
  assert.equal(prs.length, 17);
  const cooks = issues.filter((one) => one.labels.includes("taken")).map((one) => one.number);
  assert.equal(cooks.length, 4);
  const actions = decide(issues, prs, context({ places: 8, running: { cooks, passes: [], manager: false, supervisor: true } }));
  const epicOf = new Map(issues.map((one) => [one.number, one.epic]));
  assert.deepEqual([...new Set(takes(actions).map((n) => epicOf.get(n)))], [4931, 4970, undefined]);
  assert.deepEqual(takes(actions), [4936, 4973, 4974, 5000]);
  assert.deepEqual(actions.filter((a) => a.kind !== "take"), [], "no cook is requeued, no pass is lost, no new epic is split");
});

test("a kitchen with no agent running that takes none of its ready tickets says why, once, and again when the reason changes (#5911)", () => {
  const lines: string[] = [];
  const say = idleLog((line) => lines.push(line));
  const idle = (issues: Issue[], prs: PullRequest[] = [], extra: Partial<Context> = {}) => {
    const ctx = context({ running: { cooks: [], passes: [], manager: false, supervisor: false }, ...extra });
    say(issues, prs, decide(issues, prs, ctx), ctx);
  };
  const waiting = [issue(10, ["epic", "prio:1"], { split: true }), child(11, 10, ["fire", "parked"]), issue(20, ["epic", "prio:2"], { split: true }), child(21, 20), child(22, 20, ["fire"], { dependsOn: [99] }), issue(99, ["human"])];
  idle(waiting, [], { lastSupervisor: 1e9 });
  idle(waiting, [], { lastSupervisor: 1e9 });
  assert.deepEqual(lines, ["idle, with ready tickets and no take: #21 (it waits for the place of epic #10); #22 (it depends on #99)"]);
  idle([issue(1, ["fire"])], [], { places: 0, lastSupervisor: 1e9 });
  assert.equal(lines.length, 2);
  assert.match(lines[1] ?? "", /#1 \(the kitchen has no place for a cook/);
  // A ticket taken, or any agent at work, is not idleness.
  idle([issue(1, ["fire"])], [], { lastSupervisor: 1e9 });
  assert.equal(lines.length, 2);
});

test("with no agent running, a child of an unparked split epic carrying fire is taken, its PR open or not (#5915)", () => {
  const epic = issue(5761, ["epic", "prio:2"], { split: true, children: [5859, 5898, 5866, 5800] });
  const issues = [epic, issue(5859, ["fire", "try:2"], { epic: 5761 }), issue(5898, ["fire"], { epic: 5761 }), issue(5866, ["fire"], { epic: 5761 })];
  const prs = [pr(5859), pr(5898)];
  const actions = decide(issues, prs, context({ places: 3 }));
  assert.deepEqual(actions.filter((a) => a.kind === "take" || a.kind === "review").map((a) => (a as { issue: number }).issue).sort(), [5859, 5866, 5898]);
});

test("children of an unparked epic with open PRs are taken beside an approved parked:chef epic with a mergeable PR, no agent running (#5919)", () => {
  const epic = issue(5761, ["epic", "prio:2"], { split: true, children: [5859, 5898, 5866, 5800] });
  const chefEpic = issue(5759, ["epic", "prio:2", "parked:chef", "approved"], { split: true, children: [5700, 5701] });
  const issues = [chefEpic, epic, issue(5859, ["fire", "prio:2", "try:2"], { epic: 5761 }), issue(5898, ["fire", "prio:2"], { epic: 5761 }), issue(5866, ["fire", "prio:2"], { epic: 5761 })];
  const prs = [pr(5859), pr(5898), pr(5759)];
  const actions = decide(issues, prs, context({ places: 3 }));
  assert.ok(actions.some((a) => a.kind === "take"), JSON.stringify(actions));
});

test("the idle line and the supervisor's facts name why a ready ticket is not taken, and the parked ones are left out (#5919)", () => {
  const lines: string[] = [];
  const issues = [issue(2, ["fire", "parked"]), issue(3, ["fire"])];
  idleLog((line) => lines.push(line))(issues, [], [], { places: 2, running: { cooks: [], passes: [], manager: false, supervisor: false } });
  assert.equal(lines[0], "idle, with ready tickets and no take: #3 (no rule takes it)");
});

test("a ready ticket left only because the places are full says so, not 'no rule takes it' (#5919)", () => {
  const issues = [issue(1, ["fire"]), issue(2, ["fire"]), issue(3, ["fire"])];
  const running = { cooks: [9], passes: [], manager: false, supervisor: false };
  // One place, one cook running: every ready ticket waits for a place.
  for (const why of readyReasons(issues, [], { places: 1, running }).values()) assert.match(why, /places are full \(1 cooks running, 0 taken this turn, 1 places\)/);
  // Two places, one cook, one take this turn: the others wait for a place too.
  for (const why of readyReasons(issues, [], { places: 2, running }, 1).values()) assert.match(why, /places are full/);
  // A free place left and nothing takes the ticket: the old answer stands.
  assert.equal(readyReasons(issues, [], { places: 2, running }, 0).get(1), "no rule takes it");
});

test("with no agent running, open unparked fire tickets carrying triage, model, effort and spent labels are taken by priority (#5923)", () => {
  const labels = (n: number) => ["fire", "prio:2", "triage:ready", "model:sonnet", "effort:low", "spent:340k", ...(n === 5902 ? ["try:1"] : [])];
  const issues = [5890, 5895, 5902, 5905].map((n) => issue(n, labels(n)));
  const actions = decide(issues, [], context({ places: 2 }));
  assert.deepEqual(actions.filter((a) => a.kind === "take").map((a) => (a as { issue: number }).issue), [5890, 5895]);
});

test("a ready ticket of an untrusted author, or carrying human or idea, is shown as waiting for someone, never left silently idle (#5925)", () => {
  const lines: string[] = [];
  const issues = [issue(1, ["fire", "prio:2", "triage"], { trusted: false }), issue(2, ["fire", "human"]), issue(3, ["fire", "idea"])];
  idleLog((line) => lines.push(line))(issues, [], [], { places: 2, running: { cooks: [], passes: [], manager: false, supervisor: false } });
  assert.match(lines[0] ?? "", /#1 \(its author is not trusted: a writer labels it `accepted`.*#2 \(it carries `human`.*#3 \(it carries `idea`/);
});

test("eight open fire tickets (prio:2, triage, model and effort labels) with no agent running: parked, none is taken; once the supervisor unparks them, a cook is taken in the same decision (#6030)", () => {
  const labels = (parked: boolean) => ["fire", "prio:2", "triage", "model:opus", "effort:high", ...(parked ? ["parked"] : [])];
  const tickets = (parked: boolean) => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => issue(6000 + n, labels(parked)));
  assert.deepEqual(takes(decide(tickets(true), [], context())), []);
  assert.deepEqual(takes(decide(tickets(false), [], context())), [6001, 6002]);
});

test("eight open unparked fire tickets (triage), a sibling parked:chef, no agent, no PR: a cook is taken; if they depend on the sibling, each says it waits for it, parked for the chef (#6041)", () => {
  const labels = ["fire", "prio:2", "triage", "model:opus", "effort:high"];
  const sibling = issue(6000, ["prio:2", "parked:chef"]);
  const free = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => issue(6000 + n, labels));
  assert.deepEqual(takes(decide([sibling, ...free], [], context())), [6001, 6002]);
  const waiting = free.map((one) => ({ ...one, dependsOn: [6000] }));
  assert.deepEqual(takes(decide([sibling, ...waiting], [], context())), []);
  const reasons = readyReasons([sibling, ...waiting], [], context());
  assert.deepEqual([...reasons.values()], waiting.map(() => "it depends on #6000 (parked for the chef)"));
});

test("an in-pass ticket with a green, conflict-free pull request and no running agent gets a pass (#6104)", () => {
  const actions = decide([issue(1, ["in-pass"]), issue(2, ["in-pass"])], [pr(1), pr(2)], context({ running: { cooks: [], passes: [], manager: false, supervisor: false } }));
  assert.deepEqual(actions.filter((a) => a.kind === "review"), [{ kind: "review", issue: 1, pr: 1001 }, { kind: "review", issue: 2, pr: 1002 }]);
});

test("an in-pass delivery is judged whatever open ticket its body or blockers name, the repair of main or of its proof tool included: nothing in the pass waits (#6166)", () => {
  const idle = context({ running: { cooks: [], passes: [], manager: false, supervisor: false } });
  const held = issue(1, ["in-pass"], { dependsOn: [9] }), repairMain = issue(2, ["in-pass", "prio:0"], { dependsOn: [9] }), repair = issue(9, ["fire", "prio:0", "proof-repair"]);
  assert.deepEqual(decide([held, repairMain, repair], [pr(1), pr(2)], idle).filter((a) => a.kind === "review"), [{ kind: "review", issue: 2, pr: 1002 }, { kind: "review", issue: 1, pr: 1001 }], "repair-main first");
  assert.deepEqual(decide([held, repair], [pr(1)], idle).filter((a) => a.kind === "take"), [{ kind: "take", issue: 9 }], "the repair is taken by a cook, never parked for the chef");
});

test("every in-pass ticket with a green PR and no conflict is judged, whatever its other labels, number or the ten PRs around it, once no pass runs for it (#6190)", () => {
  const others = ["", "prio:0", "repair-main", "proof-repair", "try:2", "fire", "ready", "approved", "human", "idea", "taken"];
  const crowd = Array.from({ length: 10 }, (_, i) => pr(2000 + i, { checks: i % 2 === 0 ? "pending" : "success", conflicting: i === 3 }));
  for (const label of others) for (const first of [1404, 1412]) {
    const issues = [issue(first, ["in-pass", ...(label === "" ? [] : [label])]), ...crowd.map((one) => issue(one.issue, ["in-pass"]))];
    const actions = decide(issues, [pr(first), ...crowd], context());
    assert.ok(actions.some((a) => a.kind === "review" && a.issue === first), `#${first} with "${label}" is judged: ${JSON.stringify(actions)}`);
  }
});
