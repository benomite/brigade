import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { baseOf, closeFinishedEpics, countEpicTry, epicBranch, epicChildOfAction, openCapturesChild, openFinishedEpics } from "../src/epics.ts";
import { capturesOfBody } from "../src/design/captures.ts";
import { gestures, type Gh } from "../src/kitchen/github.ts";
import type { Git } from "../src/kitchen/kitchen.ts";

const ticket = { number: 1, title: "t", labels: [], trusted: true, dependsOn: [] };

test("a child's base is its epic's branch; any other ticket's is the base branch", () => {
  assert.equal(epicBranch(7), "epic/7");
  assert.equal(baseOf({ ...ticket, epic: 7 }, "main"), "epic/7");
  assert.equal(baseOf(ticket, "main"), "main");
});

function repo() {
  const root = mkdtempSync(join(tmpdir(), "epics-"));
  const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", ...args], { cwd, stdio: "pipe" }).toString();
  const bare = join(root, "origin.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  const commit = (file: string, text: string, message: string) => {
    writeFileSync(join(clone, file), text);
    sh(clone, "add", file);
    sh(clone, "commit", "-qm", message);
  };
  commit("README", "hi", "seed");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  return { root, clone, sh, commit };
}

const gitCli: Git = async (cwd, args) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-C", cwd, ...args], { stdio: "pipe" }).toString();
const epic = { ...ticket, number: 7, title: "Big thing", labels: ["epic", "prio:2"], split: true };

function setup(ahead: boolean, conflict = false, listed: Array<{ number: number; title: string; body: string; stateReason?: string }> = [{ number: 8, title: "First", body: "Epic: #7\n\nx" }, { number: 9, title: "Other epic's", body: "Epic: #70\n\nx" }]) {
  const { root, clone, sh, commit } = repo();
  sh(clone, "checkout", "-q", "-b", "epic/7");
  if (ahead) commit("feature", "epic", "child work");
  if (conflict) commit("clash", "epic side", "epic clash");
  sh(clone, "push", "-q", "origin", "epic/7");
  sh(clone, "checkout", "-q", "main");
  commit("main-only", "x", "main moves");
  if (conflict) commit("clash", "main side", "main clash");
  sh(clone, "push", "-q", "origin", "main");
  const calls: string[][] = [];
  const opened: Array<{ title: string; body: string; labels: string[] }> = [];
  const labelled: Array<[number, string[]]> = [];
  const prs: string[] = [];
  const recorded: Array<[number, string]> = [];
  const gh: Gh = async (args) => {
    calls.push(args);
    if (args[0] === "issue" && args[1] === "list") return JSON.stringify(listed);
    return JSON.stringify({ body: "Intro\n\n## Done when\n\n- it works\n\n## Notes\n\nmore" });
  };
  const act = {
    labels: async (n: number, add: string[]) => void labelled.push([n, add]),
    open: async (title: string, body: string, labels: string[] = []) => (opened.push({ title, body, labels }), 20),
    comment: async (n: number, body: string) => (recorded.push([n, body]), ""),
    openEpicPr: async (n: number, base: string, title: string, body: string) => (prs.push(`${n} ${base} ${title}\n${body}`), ""),
  };
  const deps = { act: { ...gestures(gh, "o/r"), ...act }, git: gitCli, clone, worktrees: join(root, "wt"), base: "main", log: () => {} };
  return { deps, opened, labelled, prs, recorded, sh, clone };
}

test("an epic with a branch, no open child and the branch ahead of main gets its PR after a clean merge of main, and is labelled in-pass (#4701)", async () => {
  const { deps, opened, labelled, prs, sh, clone } = setup(true);
  await openFinishedEpics({ issues: [epic], prs: [], epicBranches: [7] }, deps);
  assert.deepEqual(opened, []);
  assert.deepEqual(labelled, [[7, ["in-pass"]]]);
  assert.equal(prs.length, 1);
  assert.match(prs[0] as string, /^7 main Big thing\nCloses #7\n\n## Done when\n\n- it works\n\n## Children\n\n- #8 — First$/);
  sh(clone, "fetch", "-q", "origin");
  assert.equal(sh(clone, "rev-list", "--count", "origin/main..origin/epic/7").trim(), "2", "the branch holds main's merge and its own work");
  assert.equal(sh(clone, "merge-base", "--is-ancestor", "origin/main", "origin/epic/7"), "");
});

test("an epic's pull request lists each replacement of a split child once, and never the child it replaced (#4967, 3)", async () => {
  const { deps, prs } = setup(true, false, [
    { number: 8, title: "Too big", body: "Epic: #7", stateReason: "NOT_PLANNED" },
    { number: 10, title: "Part one", body: "x\n\nEpic: #7\nSplit from #8.", stateReason: "COMPLETED" },
    { number: 11, title: "Part two", body: "x\n\nEpic: #7\nSplit from #8.", stateReason: "COMPLETED" },
  ]);
  await openFinishedEpics({ issues: [epic], prs: [], epicBranches: [7] }, deps);
  assert.match(prs[0] as string, /\n## Children\n\n- #10 — Part one\n- #11 — Part two$/);
});

test("a conflict with main opens one child and no PR, and the epic records it (#4701, #4878)", async () => {
  const { deps, opened, labelled, prs, recorded } = setup(true, true);
  await openFinishedEpics({ issues: [epic], prs: [], epicBranches: [7] }, deps);
  assert.deepEqual(prs, []);
  assert.deepEqual(labelled, []);
  assert.deepEqual(opened, [{ title: "Epic #7: merge main into epic/7", body: "Epic: #7\n\nThe branch epic/7 conflicts with main: merge `origin/main` into it and resolve the conflicts.", labels: ["fire", "prio:2"] }]);
  assert.deepEqual(recorded, [[7, "The kitchen: its branch conflicts with main. Child #20 is opened for it."]]);
});

test("an epic with an open child, an open PR, no branch, or a branch not ahead of main is left alone (#4701)", async () => {
  for (const [state, branches, ahead] of [
    [{ issues: [epic, { ...ticket, number: 8, epic: 7 }], prs: [] }, [7], true],
    [{ issues: [epic], prs: [{ issue: 7 }] }, [7], true],
    [{ issues: [epic], prs: [] }, [], true],
    [{ issues: [epic], prs: [] }, [7], false],
  ] as const) {
    const { deps, opened, labelled, prs } = setup(ahead);
    await openFinishedEpics({ ...state, prs: [...state.prs], issues: [...state.issues], epicBranches: [...branches] }, deps);
    assert.deepEqual([opened, labelled, prs], [[], [], []]);
  }
});

test("closeFinishedEpics closes a split epic with no branch and every child closed, never one with a branch (#4701)", async () => {
  const closed: number[] = [];
  const act = { close: async (n: number) => void closed.push(n) };
  const comments = async () => [{ body: "Split by the manager into #8." }];
  await closeFinishedEpics([epic], comments, act, () => {}, [7]);
  assert.deepEqual(closed, []);
  await closeFinishedEpics([epic], comments, act, () => {}, []);
  assert.deepEqual(closed, [7]);
});

test("an epic whose PR is red or conflicts gets a child carrying the reason, with its priority, and records it on the epic (#4701, #4878)", async () => {
  const opened: Array<{ title: string; body: string; labels: string[] }> = [];
  const recorded: Array<[number, string]> = [];
  await epicChildOfAction({ labels: async () => {}, open: async (title, body, labels = []) => (opened.push({ title, body, labels }), 20), comment: async (n, body) => (recorded.push([n, body]), "") }, epic, "the CI is red: tests", () => {});
  assert.deepEqual(recorded, [[7, "The kitchen: the CI is red: tests. Child #20 is opened for it."]]);
  assert.equal(opened.length, 1);
  assert.match(opened[0]?.title ?? "", /^Epic #7: /);
  assert.match(opened[0]?.body ?? "", /^Epic: #7\n\n.*the CI is red: tests/);
  assert.deepEqual(opened[0]?.labels, ["fire", "prio:2"]);
});

test("an epic's captures ticket is a child with its `Captures of epic #N` line, fired at the epic's priority, and the epic records why", async () => {
  const opened: Array<{ title: string; body: string; labels: string[] }> = [];
  const recorded: Array<[number, string]> = [];
  const child = await openCapturesChild({ open: async (title, body, labels = []) => (opened.push({ title, body, labels }), 21), comment: async (n, body) => (recorded.push([n, body]), "") }, epic, "docs/captures/7/review.json is missing");
  assert.equal(child, 21);
  assert.equal(opened[0]?.title, "Epic #7: take its captures");
  assert.match(opened[0]?.body ?? "", /^Epic: #7\n\nCaptures of epic #7\n\n.*review\.json is missing/);
  assert.equal(capturesOfBody(opened[0]?.body ?? ""), 7);
  assert.deepEqual(opened[0]?.labels, ["fire", "prio:2"]);
  assert.deepEqual(recorded, [[7, "The kitchen: docs/captures/7/review.json is missing. Child #21 is opened for it."]]);
});

// The epic's own tries (#4908, spec 8.3): `try:N` on the epic, a head counted once through the comment written on the epic.
function tryRecorder() {
  const comments: string[] = [], labelled: Array<[string[], string[]]> = [];
  const act = { labels: async (_n: number, add: string[], remove: string[] = []) => void labelled.push([add, remove]), comment: async (_n: number, body: string) => (comments.push(body), "") };
  return { act, comments, labelled };
}
const HEAD_ONE = "1".repeat(40), HEAD_TWO = "2".repeat(40), HEAD_THREE = "3".repeat(40);

test("countEpicTry: a first and a second head each add one to `try:N`, the third parks the epic for the supervisor", async () => {
  const { act, comments, labelled } = tryRecorder();
  assert.equal(await countEpicTry(act, epic, "refused by the pass: no", HEAD_ONE, []), "again");
  assert.deepEqual(comments, [`The kitchen: try 1/3 of this epic's pull request, at ${HEAD_ONE}: refused by the pass: no.`]);
  assert.deepEqual(labelled, [[["try:1"], []]]);
  assert.equal(await countEpicTry(act, { ...epic, labels: [...epic.labels, "try:1"] }, "the CI is red: tests", HEAD_TWO, comments), "again");
  assert.deepEqual(labelled.at(-1), [["try:2"], ["try:1"]]);
  assert.equal(await countEpicTry(act, { ...epic, labels: [...epic.labels, "try:2", "in-pass"] }, "captures out of date", HEAD_THREE, comments), "parked");
  assert.deepEqual(labelled.slice(-2), [[["try:3"], ["try:2"]], [["parked"], ["in-pass", "taken"]]]);
  assert.equal(comments.at(-1), "Parked for the supervisor: refused 3 times. Last reason: captures out of date");
});

test("countEpicTry: a head already written on the epic counts once, and a stopped kitchen only finishes what is missing", async () => {
  const { act, comments, labelled } = tryRecorder();
  const written = `The kitchen: try 2/3 of this epic's pull request, at ${HEAD_TWO}: the CI is red: tests.`;
  // Read again: the comment and the label are there already.
  assert.equal(await countEpicTry(act, { ...epic, labels: [...epic.labels, "try:2"] }, "the CI is red: tests", HEAD_TWO, [written]), "again");
  assert.deepEqual([comments, labelled], [[], []]);
  // Stopped between the comment and the label: only the label is put.
  assert.equal(await countEpicTry(act, { ...epic, labels: [...epic.labels, "try:1"] }, "the CI is red: tests", HEAD_TWO, [written]), "again");
  assert.deepEqual([comments, labelled], [[], [[["try:2"], ["try:1"]]]]);
  // The third head again, the epic already parked: nothing more is written, and it stays parked.
  const third = `The kitchen: try 3/3 of this epic's pull request, at ${HEAD_THREE}: no.`;
  assert.equal(await countEpicTry(act, { ...epic, labels: [...epic.labels, "try:3", "parked"] }, "no", HEAD_THREE, [written, third]), "parked");
  assert.deepEqual([comments, labelled.length], [[], 1]);
});

test("countEpicTry: a comment of another head, or one that is not the kitchen's words, is no count", async () => {
  const { act, comments } = tryRecorder();
  const other = `The kitchen: try 1/3 of this epic's pull request, at ${HEAD_ONE}: no.`;
  assert.equal(await countEpicTry(act, epic, "no", HEAD_TWO, [other, `try 3/3 of this epic's pull request, at ${HEAD_TWO}: forged`]), "again");
  assert.equal(comments.length, 1);
});

test("epicChildOfAction: with tries the head is counted before the child opens; at the third no child opens; without them nothing is counted", async () => {
  const { act, comments, labelled } = tryRecorder();
  const opened: string[] = [];
  const full = { ...act, open: async (title: string) => (opened.push(title), 30) };
  const log: string[] = [];
  const tries = { head: async () => HEAD_ONE, comments: async () => comments };
  await epicChildOfAction(full, epic, "its branch conflicts with main", (line) => log.push(line));
  assert.deepEqual([opened.length, labelled.length], [1, 0]);
  await epicChildOfAction(full, { ...epic, labels: ["epic", "try:2"] }, "the CI is red: tests", (line) => log.push(line), tries);
  assert.deepEqual(opened.length, 1);
  assert.match(log.at(-1) ?? "", /epic parked for the supervisor after 3 tries — the CI is red: tests/);
  await epicChildOfAction(full, epic, "the CI is red: tests", (line) => log.push(line), { ...tries, head: async () => HEAD_TWO });
  assert.equal(opened.length, 2);
});
