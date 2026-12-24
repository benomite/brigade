import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SYNC_EVERY_MS, syncEpicBranches, syncTitle } from "../src/epic-sync.ts";
import type { Issue } from "../src/kitchen/decide.ts";
import { githubCodeHost } from "../src/code-host/github/github.ts";
import type { Gh } from "../src/code-host/github/gh.ts";
import type { Git } from "../src/kitchen/kitchen.ts";

const gitCli: Git = async (cwd, args) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-C", cwd, ...args], { stdio: "pipe" }).toString();
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", ...args], { cwd, stdio: "pipe" }).toString().trim();
const epicIssue = (labels: string[] = []): Issue => ({ number: 7, title: "Big thing", labels: ["epic", "prio:2", ...labels], trusted: true, dependsOn: [] });

// A real origin with `main` and `epic/7`, and a fake GitHub that answers the CI of `main` (`mainCi`) and records what is opened.
function kitchen() {
  const root = mkdtempSync(join(tmpdir(), "epic-sync-"));
  const bare = join(root, "origin.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  const work = join(root, "work");
  execFileSync("git", ["clone", "-q", bare, work], { stdio: "pipe" });
  const commit = (file: string, text: string, message: string) => (writeFileSync(join(work, file), text), sh(work, "add", file), sh(work, "commit", "-qm", message));
  commit("README", "hi", "seed");
  sh(work, "push", "-q", "origin", "HEAD:main");
  sh(work, "checkout", "-q", "-b", "epic/7");
  commit("feature", "epic", "epic work");
  sh(work, "push", "-q", "origin", "epic/7");
  sh(work, "checkout", "-q", "main");
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  const world = { mainCi: "success", now: 10 * SYNC_EVERY_MS, calls: 0, opened: [] as Array<{ title: string; body: string; labels: string[] }>, comments: [] as string[] };
  const gh: Gh = async (args) => {
    world.calls++;
    if (args[1]?.includes("/actions/runs?branch=main")) return JSON.stringify({ workflow_runs: [{ id: 1, workflow_id: 1, name: "ci", status: "completed", conclusion: world.mainCi }] });
    if (args[1]?.includes("/jobs")) return JSON.stringify({ jobs: [] });
    throw new Error(`unexpected gh ${args.join(" ")}`);
  };
  const act = { ...githubCodeHost(gh, "o/r"), open: async (title: string, body: string, labels: string[] = []) => (world.opened.push({ title, body, labels }), 20 + world.opened.length), comment: async (_n: number, body: string) => (world.comments.push(body), "") };
  const state = join(root, "state");
  execFileSync("mkdir", ["-p", state]);
  // One turn of the kitchen; a "restart" is a new call, all that lives in memory being the arguments.
  const turn = (issues: Issue[], prs: Array<{ issue: number }> = []) =>
    syncEpicBranches({ issues, prs, epicBranches: [7] }, { act, git: gitCli, clone, worktrees: join(root, "wt"), base: "main", state, now: () => world.now, log: () => {} });
  const mainMoves = (file = "main-only", text = "x") => (commit(file, text, `main moves ${file}`), sh(work, "push", "-q", "origin", "HEAD:main"));
  const epicClashes = () => (sh(work, "checkout", "-q", "epic/7"), commit("clash", "epic side", "epic clash"), sh(work, "push", "-q", "origin", "epic/7"), sh(work, "checkout", "-q", "main"));
  const sha = (ref: string) => sh(work, "ls-remote", "origin", ref).split("\t")[0] as string;
  const parents = (ref: string) => (sh(work, "fetch", "-q", "origin"), sh(work, "rev-list", "--parents", "-n", "1", `origin/${ref}`).split(" ").length - 1);
  return { world, turn, mainMoves, epicClashes, sha, parents, work, root, state, bare, commit };
}

test("main is green and moved: it is merged into the epic's branch with a real merge commit (#4953)", async () => {
  const k = kitchen();
  k.mainMoves();
  await k.turn([epicIssue()]);
  assert.equal(k.parents("epic/7"), 2, "a merge commit has two parents");
  sh(k.work, "merge-base", "--is-ancestor", "origin/main", "origin/epic/7");
  assert.equal(k.world.opened.length, 0);
});

test("an epic branch that main only moved past still gets a merge commit, not a fast-forward (#4953)", async () => {
  const k = kitchen();
  sh(k.work, "push", "-q", "--force", "origin", "main:refs/heads/epic/7"); // the branch holds nothing of its own
  k.mainMoves();
  await k.turn([epicIssue()]);
  assert.equal(k.parents("epic/7"), 2);
});

test("it merges at most once an hour per epic, and only when main moved (#4953)", async () => {
  const k = kitchen();
  k.mainMoves("a");
  await k.turn([epicIssue()]);
  const first = k.sha("refs/heads/epic/7");
  k.world.now += SYNC_EVERY_MS / 2;
  k.mainMoves("b");
  await k.turn([epicIssue()]);
  assert.equal(k.sha("refs/heads/epic/7"), first, "main moved again 30 minutes later: not yet");
  k.world.now += SYNC_EVERY_MS / 2;
  await k.turn([epicIssue()]);
  assert.notEqual(k.sha("refs/heads/epic/7"), first, "an hour after the last merge it takes main in");
  const second = k.sha("refs/heads/epic/7");
  k.world.now += 5 * SYNC_EVERY_MS;
  const calls = k.world.calls;
  await k.turn([epicIssue()]);
  assert.equal(k.sha("refs/heads/epic/7"), second, "main did not move");
  assert.equal(k.world.calls, calls, "and the CI of main is not read for nothing");
});

test("the hour survives a restart: the last look is a file (#4953)", async () => {
  const k = kitchen();
  k.mainMoves("a");
  await k.turn([epicIssue()]);
  assert.ok(existsSync(join(k.state, "epic-sync.json")));
  const first = k.sha("refs/heads/epic/7");
  k.mainMoves("b");
  k.world.now += 60_000;
  await k.turn([epicIssue()]); // a new call holds nothing in memory
  assert.equal(k.sha("refs/heads/epic/7"), first);
  assert.equal(Object.keys(JSON.parse(readFileSync(join(k.state, "epic-sync.json"), "utf8"))).join(), "7");
});

test("an epic opened before this change has no last look and is brought up to date at once (#4953)", async () => {
  const k = kitchen();
  k.mainMoves();
  assert.equal(existsSync(join(k.state, "epic-sync.json")), false);
  await k.turn([epicIssue()]);
  assert.equal(k.parents("epic/7"), 2);
});

test("main that is not green is not merged (#4953)", async () => {
  const k = kitchen();
  k.mainMoves();
  const before = k.sha("refs/heads/epic/7");
  k.world.mainCi = "failure";
  await k.turn([epicIssue()]);
  assert.equal(k.sha("refs/heads/epic/7"), before);
});

test("a conflict pushes nothing and opens one prio:0 child naming the files; no second, even after a restart (#4953)", async () => {
  const k = kitchen();
  k.epicClashes();
  k.mainMoves("clash", "main side");
  const before = k.sha("refs/heads/epic/7");
  const issues = [epicIssue()];
  await k.turn(issues);
  assert.equal(k.sha("refs/heads/epic/7"), before, "nothing is pushed");
  assert.equal(k.world.opened.length, 1);
  assert.deepEqual(k.world.opened[0]?.labels, ["fire", "prio:0"]);
  assert.equal(k.world.opened[0]?.title, syncTitle(7, "main"));
  assert.match(k.world.opened[0]?.body ?? "", /`clash`/);
  k.world.now += 3 * SYNC_EVERY_MS;
  k.mainMoves("other");
  await k.turn(issues); // the same process: its own child is in the list
  const fresh: Issue[] = [epicIssue(), { number: 21, title: syncTitle(7, "main"), labels: ["fire", "prio:0"], trusted: true, dependsOn: [], epic: 7 }];
  await k.turn(fresh); // a restart: the open child is read back from GitHub
  assert.equal(k.world.opened.length, 1, "one child while it is open");
  assert.equal(k.sha("refs/heads/epic/7"), before);
});

const QUIET = [{ labels: ["in-pass"], prs: [{ issue: 7 }] }, { labels: ["parked:chef", "approved"], prs: [{ issue: 7 }] }, { labels: ["in-pass"], prs: [] }, { labels: ["human"], prs: [] }];
for (const quiet of QUIET) test(`a final pull request at the pass or waiting for the chef (${quiet.labels.join()}) is not changed by a clean merge, but a conflict still opens its child (#4953)`, async () => {
    const k = kitchen();
    k.mainMoves();
    const before = k.sha("refs/heads/epic/7");
    await k.turn([epicIssue(quiet.labels)], quiet.prs);
    assert.equal(k.sha("refs/heads/epic/7"), before, quiet.labels.join());
    assert.equal(k.world.opened.length, 0);
    k.world.now += 2 * SYNC_EVERY_MS;
    k.epicClashes();
    k.mainMoves("clash", "main side");
    await k.turn([epicIssue(quiet.labels)], quiet.prs);
    assert.equal(k.sha("refs/heads/epic/7"), sh(k.work, "ls-remote", "origin", "refs/heads/epic/7").split("\t")[0]);
    assert.equal(k.world.opened.length, 1, "the conflict is said");
    assert.deepEqual(k.world.opened.at(0)?.labels, ["fire", "prio:0"]);
    // The epic's own pass already opened a child for the conflict: no second one.
    k.world.now += 2 * SYNC_EVERY_MS;
    k.mainMoves("again");
    await k.turn([epicIssue(quiet.labels), { number: 30, title: "Epic #7: fix its pull request (conflicts)", labels: ["fire"], trusted: true, dependsOn: [], epic: 7 }], quiet.prs);
    assert.equal(k.world.opened.length, 1);
});

test("without a label, an open final pull request alone keeps the branch as it is (#4953)", async () => {
  const k = kitchen();
  k.mainMoves();
  const before = k.sha("refs/heads/epic/7");
  await k.turn([epicIssue()], [{ issue: 7 }]);
  assert.equal(k.sha("refs/heads/epic/7"), before);
});

test("a ticket's branch being cooked is not changed; it takes the epic's branch in at its next step without a conflict (#4953)", async () => {
  const k = kitchen();
  sh(k.work, "fetch", "-q", "origin");
  const wt = join(k.root, "cook-9");
  sh(k.work, "worktree", "add", "-q", "-B", "cook/9-github", wt, "origin/epic/7");
  writeFileSync(join(wt, "ticket"), "work");
  sh(wt, "add", "ticket");
  sh(wt, "commit", "-qm", "cook work");
  sh(k.work, "push", "-q", "origin", "cook/9-github");
  const head = sh(wt, "rev-parse", "HEAD");
  k.mainMoves();
  await k.turn([epicIssue(), { number: 9, title: "child", labels: ["fire", "taken"], trusted: true, dependsOn: [], epic: 7 }]);
  assert.equal(sh(wt, "rev-parse", "HEAD"), head, "the worktree of the cook");
  assert.equal(k.sha("refs/heads/cook/9-github"), head, "its pushed branch");
  assert.equal(sh(wt, "status", "--porcelain"), "");
  // The usual step (`prepare`): the epic's branch is merged into the ticket's.
  sh(wt, "fetch", "-q", "origin");
  sh(wt, "merge", "--no-edit", "origin/epic/7");
  sh(wt, "merge-base", "--is-ancestor", "origin/main", "HEAD");
});

test("a parked epic's branch is left alone: no merge, no child, even on a conflict (#5075)", async () => {
  const k = kitchen();
  k.mainMoves();
  const before = k.sha("refs/heads/epic/7");
  await k.turn([epicIssue(["parked"])]);
  assert.equal(k.sha("refs/heads/epic/7"), before, "a clean merge is not pushed");
  k.world.now += 2 * SYNC_EVERY_MS;
  k.epicClashes();
  k.mainMoves("clash", "main side");
  const clashing = k.sha("refs/heads/epic/7");
  await k.turn([epicIssue(["parked"])]);
  assert.equal(k.sha("refs/heads/epic/7"), clashing);
  assert.equal(k.world.opened.length, 0, "no ticket for a parked epic");
});

test("once unparked, the next update handles the epic even if main has not moved (#5075)", async () => {
  const k = kitchen();
  k.mainMoves();
  await k.turn([epicIssue(["parked"])]);
  k.world.now += 2 * SYNC_EVERY_MS;
  await k.turn([epicIssue()]);
  assert.equal(k.parents("epic/7"), 2, "main is merged in");
  const conflicting = kitchen();
  conflicting.epicClashes();
  conflicting.mainMoves("clash", "main side");
  await conflicting.turn([epicIssue(["parked"])]);
  conflicting.world.now += 2 * SYNC_EVERY_MS;
  await conflicting.turn([epicIssue()]);
  assert.equal(conflicting.world.opened.length, 1, "the conflict gets its one child");
  assert.equal(conflicting.world.opened[0]?.title, syncTitle(7, "main"));
});
