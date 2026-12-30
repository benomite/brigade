// A red CI read against its base's, and a commit delivered again (split from kitchen.test.ts, #5168).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/shared/index.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh, turnsUntil, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import {  } from "../support/kitchen-scenes.ts";
import { repairTitle } from "../../src/epics/epic-ci.ts";

// A red CI read against its base's (#4924): a real git origin, a clock, and a restart that is a new kitchen on the same state.
const failLog = (...tests: string[]) => `${tests.map((name) => `tests\tRun tests\t2026-11-30T10:00:00Z ✖ ${name} (1.5ms)`).join("\n")}\n`;
const MINUTE = 60_000;
// `repairs`: the ticket repairs its base, `main` (`repair-main`) or its epic's branch `epic/2` (its repair ticket, #5174).
function redKitchen(ticketFails: string[], baseFails: string[] | null, repairs?: "main" | "epic", labels: string[] = []) {
  const { root, clone, seed } = origin();
  const fake = fakeGh();
  const issue = repairs === "epic" ? fake.add(repairTitle(2), ["in-pass", ...labels], "Epic: #2") : fake.add("Add a feature", ["in-pass", ...(repairs === "main" ? ["repair-main"] : []), ...labels]);
  if (repairs === "epic") fake.options.epicBranches.push(fake.add("Big thing", ["epic"]));
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1");
  fake.prs.push({ number: 100, head: "cook/1", checks: "FAILURE", merged: false, log: failLog(...ticketFails), ...(repairs === "epic" ? { base: "epic/2" } : {}) });
  const runs = baseFails === null ? [] : [{ name: "tests", conclusion: baseFails.length > 0 ? "failure" : "success", status: "completed", log: failLog(...baseFails) }];
  if (repairs === "epic") fake.options.epicRuns = runs;
  else fake.options.base = runs;
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const launched: Kind[] = [];
  const clock = { t: 1_000_000 };
  const restart = () => openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind) => { launched.push(kind); throw new Error("no agent is launched"); },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock.t, log: () => {},
  });
  const ticket = fake.issues.get(issue) as FakeIssue;
  return { fake, seed, clone, clock, ticket, launched, restart, kitchen: restart(), tried: () => ticket.labels.filter((label) => label.startsWith("try:")), sentBack: () => ticket.comments.filter((comment) => comment.startsWith("Sent back")) };
}

test("a red CI whose failing tests all fail on the base too loses no try, sends no cook, says so and names the tests; a restart does not say it again (#4924)", async () => {
  const k = redKitchen(["a test", "b test"], ["a test", "b test", "c test"]);
  await k.kitchen.turn();
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual(k.launched, []);
  assert.equal(k.ticket.comments.length, 1, k.ticket.comments.join("\n"));
  assert.match(k.ticket.comments[0] as string, /^The CI is red, but every failing test also fails on main: a test, b test\. No try is counted/);
});

test("parts cancelled by fail-fast are no failure, on the base or on the ticket: the base is read and the ticket's job names are no tests (#4935)", async () => {
  const parts = ["tests (2/3)", "tests (3/3)"];
  const k = redKitchen(["a test"], ["a test"]);
  (k.fake.prs[0] as FakePr).cancelled = parts;
  k.fake.options.base = [{ name: "tests (1/3)", conclusion: "failure", status: "completed", log: failLog("a test") }, ...parts.map((name) => ({ name, conclusion: "cancelled", status: "completed", log: "" }))];
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual(k.launched, []);
  assert.match(k.ticket.comments.join("\n"), /every failing test also fails on main: a test\. /);
  assert.doesNotMatch(k.ticket.comments.join("\n"), /tests \(/);
  // With a test of its own, only that one is sent back.
  const j = redKitchen(["a test", "mine"], ["a test"]);
  (j.fake.prs[0] as FakePr).cancelled = parts;
  j.fake.options.base = k.fake.options.base;
  await j.kitchen.turn();
  assert.equal(j.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: mine");
});

test("a red CI the kitchen could not speak of (base unread, its state disk refusing writes) goes back to a cook 5 minutes after it ended, naming the failing check, never left in the pass (#6139)", async () => {
  const k = redKitchen(["mine"], null);
  (k.fake.prs[0] as FakePr).completedAt = new Date(k.clock.t).toISOString();
  mkdirSync(join(dirname(k.clone), "state", "base-waits.json"), { recursive: true }); // a write there fails, as on a full disk
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.ticket.comments], [["in-pass"], []]);
  k.clock.t += 5 * MINUTE;
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels, ["try:1"]);
  assert.equal(k.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: tests");
});

test("a comment after a red CI whose base is unread does not hold it in the pass: it goes back 5 minutes after the red, restart or not (#6139)", async () => {
  const k = redKitchen(["mine"], null);
  (k.fake.prs[0] as FakePr).completedAt = new Date(k.clock.t).toISOString();
  await k.kitchen.turn();
  k.ticket.comments.push("Any news?");
  k.ticket.saidAt = new Date(k.clock.t + MINUTE).toISOString();
  k.clock.t += 4 * MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  k.clock.t += MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.equal(k.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: tests");
});

test("a silent red CI on its last try is parked for the supervisor, naming the failing check, never left in the pass (#6139)", async () => {
  const k = redKitchen(["mine"], null, undefined, ["try:2"]);
  (k.fake.prs[0] as FakePr).completedAt = new Date(k.clock.t - 5 * MINUTE).toISOString();
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels.filter((label) => label !== "try:2"), ["parked"]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: the CI is red: tests/);
});

test("a red CI with one test failing only on the ticket goes back to a cook, and the message names only that test (#4924)", async () => {
  const k = redKitchen(["a test", "mine"], ["a test"]);
  await k.kitchen.turn();
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.equal(k.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: mine");
});

for (const repairs of ["epic", "main"] as const) {
  const base = repairs === "epic" ? "epic/2" : "main";
  test(`the ticket that repairs ${base} never waits for ${base} to be repaired: its red CI goes back to a cook and counts a try, and after the last one it parks as usual (#5174)`, async () => {
    const k = redKitchen(["a test"], ["a test", "b test"], repairs);
    await k.kitchen.turn();
    assert.deepEqual(k.tried(), ["try:1"]);
    assert.equal(k.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: a test");
    assert.doesNotMatch(k.ticket.comments.join("\n"), /to be repaired/);
    const last = redKitchen(["a test"], ["a test"], repairs, ["try:2"]);
    await last.kitchen.turn();
    assert.ok(last.ticket.labels.includes("parked"), last.ticket.labels.join());
    assert.match(last.ticket.comments.join("\n"), /^Parked for the supervisor: refused 3 times\. Last reason: the CI is red: a test/);
    assert.doesNotMatch(last.ticket.comments.join("\n"), /to be repaired/);
  });

  test(`the ticket that repairs ${base}, already waiting for it when the station is updated, goes back to a cook on its own (#5174)`, async () => {
    const k = redKitchen(["a test"], ["a test"], repairs);
    // The wait the station wrote before this delivery.
    const state = join(dirname(k.clone), "state");
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, "base-waits.json"), JSON.stringify({ 1: { since: 0, said: "a test" } }));
    await k.restart().turn();
    assert.deepEqual(k.tried(), ["try:1"]);
    assert.equal(k.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: a test");
    assert.deepEqual(JSON.parse(readFileSync(join(state, "base-waits.json"), "utf8")), {});
  });
}

test("a ticket on an epic's branch that does not repair it still waits for it, with no try (#5174)", async () => {
  const k = redKitchen(["a test"], ["a test"], "epic");
  k.ticket.title = "Add a feature";
  await k.kitchen.turn();
  assert.deepEqual([k.tried(), k.sentBack()], [[], []]);
  assert.match(k.ticket.comments.join("\n"), /every failing test also fails on epic\/2: a test\. No try is counted and no cook is sent: it waits for epic\/2 to be repaired\./);
});

test("a ticket waiting for a base that stays red for thirty minutes is parked for the supervisor with the tests, not left in pass for ever (#5708)", async () => {
  const k = redKitchen(["a test"], ["a test"], "epic");
  k.ticket.title = "Add a feature";
  await k.kitchen.turn();
  k.clock.t += 29 * MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  k.clock.t += 2 * MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["parked"]);
  assert.match(k.ticket.comments.at(-1) as string, /^Parked for the supervisor: the CI has been red for 31 minutes only on tests that also fail on epic\/2 \(a test\)/);
  assert.deepEqual(k.launched, []);
});

test("a base result missing or unfinished is waited for, then compared when it arrives (#4924)", async () => {
  const k = redKitchen(["a test"], null);
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.ticket.comments], [["in-pass"], []]);
  k.fake.options.base = [{ name: "tests", conclusion: "", status: "in_progress", log: "" }];
  k.clock.t += 4 * MINUTE;
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.ticket.comments], [["in-pass"], []]);
  k.fake.options.base = [{ name: "tests", conclusion: "failure", status: "completed", log: failLog("a test") }];
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.match(k.ticket.comments.join("\n"), /every failing test also fails on main: a test/);
  assert.deepEqual(k.launched, []);
});

test("a base result missing is waited for until 5 minutes after the red CI ended, restart or not: the ticket goes back to a cook as before (#4924, #6139)", async () => {
  const k = redKitchen(["a test"], null);
  (k.fake.prs[0] as FakePr).completedAt = new Date(k.clock.t).toISOString();
  await k.kitchen.turn();
  k.clock.t += 4 * MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  k.clock.t += MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.match(k.sentBack()[0] ?? "", /^Sent back to a cook \(try 1\/3\): the CI is red: tests/);
});

test("once the base is green, a waiting ticket takes it in and its CI runs again, with no try (#4924)", async () => {
  const k = redKitchen(["a test"], ["a test"]);
  await k.kitchen.turn();
  assert.match(k.ticket.comments.join("\n"), /waits for main to be repaired/);
  writeFileSync(join(k.seed, "fix.txt"), "fixed");
  sh(k.seed, "add", "fix.txt");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "fix the base");
  sh(k.seed, "push", "-q", "origin", "HEAD:main");
  k.fake.options.base = [{ name: "tests", conclusion: "success", status: "completed", log: "" }];
  await k.restart().turn();
  // The branch moved, so its CI runs again.
  k.fake.prs[0]!.running = true;
  const origin = join(k.clone, "..", "origin.git");
  assert.equal(sh(origin, "merge-base", "--is-ancestor", "refs/heads/main", "refs/heads/cook/1") === "", true);
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual([k.launched, k.sentBack()], [[], []]);
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.sentBack()], [["in-pass"], []]);
});

// 1 December 2026 (#5088): #5083 was delivered three times with the same commit, 2e31f21, whose CI ran once and failed on
// the duration guard. The job's log could not be read (Forbidden): its annotations, as GitHub gave them, are the cause.
const GUARD = "✖ garde de durée (#2129) : aucun test ne dure plus de 2 s\n  - test/kitchen/kitchen.test.ts : le test « a pass that ends while the CI's workflow still runs does not merge: the PR waits for the next pass, once the workflow is over (#4589) » dure 12733 ms, la limite est 2000 ms\n";
const PASSED = Array.from({ length: 30 }, (_, i) => `✔ a repair test that passed ${i} (183.961602ms)\nwarning: You appear to have cloned an empty repository.`).join("\n");
const NOTES_5083 = [
  { path: ".github", start_line: 2, annotation_level: "warning", message: "Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24: actions/checkout@v4, actions/setup-node@v4." },
  { path: ".github", start_line: 491, annotation_level: "failure", message: "Process completed with exit code 1." },
  { path: ".github", start_line: 450, annotation_level: "failure", message: `${PASSED}\nℹ tests 349\nℹ pass 349\nℹ fail 0\nℹ duration_ms 63561.503912\n\n${GUARD}` },
];
function replay5083() {
  const k = redKitchen([], []);
  const pr = k.fake.prs[0] as FakePr;
  Object.assign(pr, { sha: "2e31f21e80414cd27ac94f4e0dddc2dc4635e913", notes: NOTES_5083 });
  // Its cook delivers the same commit again: the ticket is back in pass, its pull request's head has not moved.
  const deliverAgain = () => void (k.ticket.labels = ["in-pass", ...k.tried()]);
  return { ...k, pr, deliverAgain };
}

test("#5083 replayed: one failed CI on one commit, delivered again, counts one try, runs its failed jobs once more, then parks for the supervisor with the cause (#5088)", async () => {
  const k = replay5083();
  await k.kitchen.turn();
  // The first delivery: one try, and the failed job named; its cook gets the job's whole log as a file (ci-logs.test.ts, #6330).
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.equal(k.sentBack().length, 1);
  assert.match(k.sentBack()[0] as string, /\n\nThe failed jobs \(their cook gets each one's whole log as a file\):\n- tests[^\n]*\n\n````\n[^]*\n````$/);
  // The second delivery, same commit: no new try, no cook, its failed jobs run again once.
  k.deliverAgain();
  await k.restart().turn();
  assert.deepEqual([k.tried(), k.sentBack().length, k.ticket.labels.includes("in-pass")], [["try:1"], 1, true]);
  assert.deepEqual(k.fake.options.reruns, ["7 --failed -R o/r"]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Delivered again with the same commit 2e31f21, whose CI already failed and counted one try: no try is counted/);
  // A turn that still reads the old attempt waits for the new one.
  await k.restart().turn();
  assert.deepEqual([k.ticket.labels, k.fake.options.reruns.length, k.ticket.comments.length], [["in-pass", "try:1"], 1, 2]);
  // The jobs run again fail again: parked for the supervisor, never the chef, with the cause; still one try.
  k.pr.job = 500;
  await k.restart().turn();
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef") && !k.ticket.labels.includes("in-pass"), k.ticket.labels.join());
  assert.deepEqual([k.tried(), k.sentBack().length, k.fake.options.reruns.length, k.launched], [["try:1"], 1, 1, []]);
  const parked = k.ticket.comments.at(-1) ?? "";
  assert.match(parked, /^Parked for the supervisor: commit 2e31f21 was delivered again unchanged after its CI failed, and its failed jobs failed again when run once more\./);
  assert.match(parked, /Last reason: the CI is red: tests\n\nThe failed jobs \(their cook gets each one's whole log as a file\):\n- tests[^\n]*\n\n````\n[^]*\n````$/);
});

test("a commit delivered again whose failed jobs pass when run once more is judged by the pass, with no try counted; a new commit counts its own try (#5088)", async () => {
  const k = replay5083();
  await k.kitchen.turn();
  k.deliverAgain();
  await k.kitchen.turn();
  Object.assign(k.pr, { job: 500, checks: "SUCCESS" });
  await k.kitchen.turn();
  assert.deepEqual([k.tried(), k.launched], [["try:1"], ["pass"]]);
  // Its cook then pushes a new commit, still red: that one counts.
  Object.assign(k.pr, { sha: "3f42a00", checks: "FAILURE" });
  k.deliverAgain();
  await k.restart().turn();
  assert.deepEqual([k.tried(), k.sentBack().length, k.fake.options.reruns.length], [["try:2"], 2, 1]);
});

test("a commit delivered again whose failed jobs cannot run again is parked for the supervisor with the reason, never the chef (#5088)", async () => {
  const k = replay5083();
  k.fake.options.failReruns = true;
  await k.kitchen.turn();
  k.deliverAgain();
  await k.kitchen.turn();
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef"), k.ticket.labels.join());
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: commit 2e31f21 .* its failed jobs could not run again \(.*HTTP 403/);
});

// 30 November 2026 (#4925): a failure gets onto an epic's branch, and two of its tickets are delivered with a CI that has only that failure.
// `fresh`: each turn is a new kitchen on the same state, as after a restart.
async function replay30November(fresh: boolean) {
  const { root, clone, agent, seed } = origin();
  const bare = join(root, "origin.git");
  const fake = fakeGh();
  fake.options.origin = bare;
  const epic = fake.add("Big thing", ["epic", "prio:2"]);
  const [a, b] = [fake.add("First", ["in-pass"], `Epic: #${epic}`), fake.add("Second", ["in-pass"], `Epic: #${epic}`)];
  (fake.issues.get(epic) as FakeIssue).comments.push(`Split by the manager into #${a}, #${b}.`);
  const commit = (message: string, file: string) => {
    writeFileSync(join(seed, file), message);
    sh(seed, "add", file);
    sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", message);
  };
  sh(seed, "checkout", "-q", "-b", `epic/${epic}`);
  commit("epic work", "feature.txt");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  for (const [i, n] of [a, b].entries()) {
    sh(seed, "checkout", "-q", "-B", `cook/${n}`, `epic/${epic}`);
    commit(`work ${n}`, `work-${n}.txt`);
    sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}`);
    fake.prs.push({ number: 100 + i, head: `cook/${n}`, checks: "FAILURE", merged: false, base: `epic/${epic}`, log: failLog("the failure that is on the branch") });
  }
  // The branch is red with that one failure, and main is green.
  const head = (branch: string) => sh(bare, "rev-parse", `refs/heads/${branch}`).trim();
  fake.options.results.set("main", { sha: head("main"), conclusion: "success" });
  fake.options.results.set(`epic/${epic}`, { sha: head(`epic/${epic}`), conclusion: "failure" });
  fake.options.epicRuns = [{ name: "tests", conclusion: "failure", status: "completed", log: failLog("the failure that is on the branch") }];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [], launched: Kind[] = [];
  let places = 0;
  const open = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), { command: agent, args: [], input, cwd, env, secrets: {} }), places: () => places, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  let kitchen = open();
  const turn = async () => void (await (fresh ? (kitchen = open()) : kitchen).turn());
  const tickets = () => [a, b].map((n) => fake.issues.get(n) as FakeIssue);
  const repairs = () => [...fake.issues.values()].filter((one) => one.title.includes("repair the red branch"));
  const tries = () => tickets().flatMap((one) => one.labels.filter((label) => label.startsWith("try:")));
  const out = () => lines.join("\n");

  for (let i = 0; i < 3; i++) await turn();
  const waiting = { repairs: repairs().map((one) => [one.labels, one.body.startsWith(`Epic: #${epic}\n`)]), tries: tries(), launched: [...launched], parked: tickets().flatMap((one) => one.labels.filter((label) => label !== "in-pass")) };

  // The repair is merged on the branch, and the branch is green.
  sh(seed, "checkout", "-q", `epic/${epic}`);
  commit("the repair", "repair.txt");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  (repairs()[0] as FakeIssue).closed = true;
  fake.options.results.set(`epic/${epic}`, { sha: head(`epic/${epic}`), conclusion: "success" });
  fake.options.epicRuns = [{ name: "tests", conclusion: "success", status: "completed", log: "" }];
  await turn();
  const tookIn = [a, b].map((n) => sh(bare, "merge-base", "--is-ancestor", `refs/heads/epic/${epic}`, `refs/heads/cook/${n}`) === "");
  // Their CI runs again on the new heads, and is green.
  for (const pr of fake.prs) pr.running = true;
  await turn();
  for (const pr of fake.prs) Object.assign(pr, { running: false, checks: "SUCCESS" });
  places = 2;
  // The children's pull requests: once both are merged, the epic's own one opens on main.
  const children = () => fake.prs.filter((pr) => pr.base === `epic/${epic}`);
  await turnsUntil(() => children().every((pr) => pr.merged), turn);
  return { waiting, tookIn, tries: tries(), repairs: repairs(), cooks: launched.filter((kind) => kind === "cook").length, merged: children().map((pr) => pr.merged), tickets: tickets(), out };
}

for (const fresh of [false, true]) {
  test(`${fresh ? "a restarted kitchen, at each turn" : "the kitchen"} replays 30 November: a failure on the epic branch costs its two tickets no try, one repair ticket opens, and once repaired both merge (#4925)`, async () => {
    const r = await replay30November(fresh);
    // 1, 2: two red tickets whose CI has only the branch's failure: no try, no cook, one repair at prio:0 as a child of the epic.
    assert.deepEqual(r.waiting.tries, [], r.out());
    assert.deepEqual(r.waiting.parked, [], r.out());
    assert.deepEqual(r.waiting.launched, [], r.out());
    assert.deepEqual(r.waiting.repairs, [[["fire", "prio:0"], true]], r.out());
    // 3: the repair merged and the branch green, both take it in, their CI runs again, both merge, still with no try.
    assert.deepEqual(r.tookIn, [true, true], r.out());
    assert.deepEqual(r.merged, [true, true], r.out());
    assert.deepEqual(r.tries, [], r.out());
    assert.equal(r.repairs.length, 1, r.out());
    assert.equal(r.cooks, 0, r.out());
  });
}


test("a delivery whose CI is red is fixed in place: one comment says so, and the cook takes the same branch with its earlier commit and the failing check's output (#6138)", async () => {
  const { root, clone, seed, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["in-pass", "fire"]);
  sh(seed, "checkout", "-q", "-b", "work");
  writeFileSync(join(seed, "feature.txt"), "earlier work");
  sh(seed, "add", "feature.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "#1 — earlier work");
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1");
  fake.options.origin = join(root, "origin.git");
  fake.prs.push({ number: 100, head: "cook/1", checks: "FAILURE", merged: false, log: failLog("mine") });
  fake.options.base = [{ name: "tests", conclusion: "success", status: "completed", log: "" }];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const cooks: Array<{ files: boolean; input: string; branch: string }> = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind === "cook") cooks.push({ files: readFileSync(join(cwd, "feature.txt"), "utf8") === "earlier work", input, branch: sh(cwd, "rev-parse", "--abbrev-ref", "HEAD").trim() });
      return { command: agent, args: [], input, cwd, env, secrets: {} };
    },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  const ticket = fake.issues.get(issue) as FakeIssue;
  await turnsUntil(() => cooks.length > 0, async () => { await kitchen.turn(); }, 20).catch((error) => { throw new Error(`${error.message}\n${lines.join("\n")}\n${ticket.labels}\n${ticket.comments.join("\n--\n")}`); });
  assert.deepEqual([cooks[0]?.files, cooks[0]?.branch], [true, "cook/1"]);
  assert.match(cooks[0]?.input ?? "", /mine/);
  const said = ticket.comments.filter((comment) => /fixed in place/.test(comment));
  assert.equal(said.length, 1, ticket.comments.join("\n---\n"));
  assert.match(said[0] as string, /^Sent back to a cook \(try 1\/3\): the CI is red: mine\n\nThe CI was red and is being fixed in place/);
  assert.ok(ticket.labels.includes("try:1"));
});

test("a red CI sent back for the third time is still parked for the supervisor, with its failing checks (#6138)", async () => {
  const k = redKitchen(["mine"], ["other"], undefined, ["try:2"]);
  await k.kitchen.turn();
  assert.ok(k.ticket.labels.includes("parked"), k.ticket.labels.join());
  assert.match(k.ticket.comments.join("\n"), /^Parked for the supervisor: refused 3 times\. Last reason: the CI is red: mine/);
  assert.doesNotMatch(k.ticket.comments.join("\n"), /fixed in place/);
  assert.deepEqual(k.launched, []);
});

test("a lone red job that never wrote a log, on a green base, goes back to a cook with no try counted, and delivered again is never parked as unchanged (#6696)", async () => {
  const k = redKitchen([], []);
  await k.kitchen.turn();
  assert.deepEqual(k.tried(), []);
  assert.equal(k.sentBack().length, 1);
  assert.doesNotMatch(k.sentBack()[0] as string, /\(try \d/);
  k.ticket.labels = ["in-pass"];
  await k.restart().turn();
  assert.deepEqual(k.tried(), []);
  assert.equal(k.sentBack().length, 2);
  assert.doesNotMatch(k.ticket.comments.join("\n"), /delivered again unchanged/);
});
