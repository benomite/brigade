import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STALE_AFTER_MS, SYNC_EVERY_MS, syncEpicBranches, syncTitle } from "../src/epics/epic-sync.ts";
import type { Issue } from "../src/kitchen/decide.ts";
import { githubCodeHost } from "../src/code-host/github/github.ts";
import type { Gh } from "../src/code-host/github/gh.ts";
import type { Git } from "../src/kitchen/kitchen.ts";

const gitCli: Git = async (cwd, args) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-C", cwd, ...args], { stdio: "pipe" }).toString();
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", ...args], { cwd, stdio: "pipe" }).toString().trim();
const epic: Issue = { number: 7, title: "Big thing", labels: ["epic", "prio:2"], trusted: true, dependsOn: [] };
const OLD = "on:\n  pull_request:\n";
const NEW = "on:\n  pull_request:\n  push:\n    branches: [main, 'epic/**']\n";

// An origin whose `epic/7` was made with `workflow` (none: a project without one), a fake GitHub with `runs` per commit, a real clone.
function kitchen(workflow: string | null) {
  const root = mkdtempSync(join(tmpdir(), "epic-stale-"));
  const bare = join(root, "origin.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  const work = join(root, "work");
  execFileSync("git", ["clone", "-q", bare, work], { stdio: "pipe" });
  const commit = (file: string, text: string) => (mkdirSync(join(work, file, ".."), { recursive: true }), writeFileSync(join(work, file), text), sh(work, "add", file), sh(work, "commit", "-qm", file));
  if (workflow !== null) commit(".github/workflows/tests.yml", workflow);
  commit("README", "hi");
  sh(work, "push", "-q", "origin", "HEAD:main");
  sh(work, "checkout", "-q", "-b", "epic/7");
  commit("feature", "epic");
  sh(work, "push", "-q", "origin", "epic/7");
  sh(work, "checkout", "-q", "main");
  if (workflow !== null) commit(".github/workflows/tests.yml", `${NEW}# #4919\n`); // main got #4919's workflow, the epic did not
  commit("main-only", "x");
  sh(work, "push", "-q", "origin", "HEAD:main");
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  const world = { now: 10 * SYNC_EVERY_MS, runs: new Set<string>(), calls: [] as string[], opened: [] as Array<{ title: string; labels: string[] }>, logs: [] as string[] };
  const gh: Gh = async (args) => {
    world.calls.push(args[1] ?? "");
    if (args[1]?.includes("branch=main")) return JSON.stringify({ workflow_runs: [{ id: 1, workflow_id: 1, name: "ci", status: "completed", conclusion: "success" }] });
    const sha = /head_sha=(\w+)/.exec(args[1] ?? "")?.[1] ?? "";
    return JSON.stringify({ workflow_runs: world.runs.has(sha) ? [{ id: 2, workflow_id: 1, name: "ci", status: "completed", conclusion: "success" }] : [] });
  };
  const act = { ...githubCodeHost(gh, "o/r"), open: async (title: string, _body: string, labels: string[] = []) => (world.opened.push({ title, labels }), 20 + world.opened.length), comment: async () => "" };
  const state = join(root, "state");
  mkdirSync(state);
  // One turn; a restart is another call, nothing but `state` surviving.
  const turn = (issues: Issue[] = [epic]) => syncEpicBranches({ issues, prs: [], epicBranches: [7] }, { act, git: gitCli, clone, worktrees: join(root, "wt"), base: "main", state, now: () => world.now, log: (line) => world.logs.push(line) });
  const sha = () => sh(work, "ls-remote", "origin", "refs/heads/epic/7").split("\t")[0] as string;
  const parents = () => (sh(work, "fetch", "-q", "origin"), sh(work, "rev-list", "--parents", "-n", "1", "origin/epic/7").split(" ").length - 1);
  const epicClashes = () => (sh(work, "checkout", "-q", "epic/7"), commit("main-only", "epic side"), sh(work, "push", "-q", "origin", "epic/7"), sh(work, "checkout", "-q", "main"));
  return { state, world, turn, sha, parents, work, commit, epicClashes };
}

// The kitchen looked at the epic a minute ago: the hourly merge is not due, so only the 15 minutes decide.
function looked(k: ReturnType<typeof kitchen>) {
  const tip = sh(k.work, "ls-remote", "origin", "refs/heads/main").split("\t")[0];
  writeFileSync(join(k.state, "epic-sync.json"), JSON.stringify({ 7: { at: k.world.now - 60_000, base: tip } }));
  return k;
}
const seen = async (k: ReturnType<typeof kitchen>) => (await k.turn(), k);

test("an epic made before #4919 (old workflow, no run): after 15 minutes, within the hour, the kitchen merges main in (#4954)", async () => {
  const k = looked(kitchen(OLD));
  await k.turn(); // first seen without a run
  const before = k.sha();
  k.world.now += 14 * 60_000;
  await k.turn();
  assert.equal(k.sha(), before, "14 minutes: nothing moves");
  assert.equal(k.world.opened.length, 0);
  k.world.now += 60_000;
  await k.turn();
  assert.notEqual(k.sha(), before, "15 minutes: main comes in");
  assert.equal(k.parents(), 2, "with a real merge commit");
  sh(k.work, "merge-base", "--is-ancestor", "origin/main", "origin/epic/7");
});

test("the 15 minutes survive a restart: they are kept in the state directory (#4954)", async () => {
  const k = looked(kitchen(OLD));
  await k.turn();
  const before = k.sha();
  k.world.now += 15 * 60_000; // a new call holds nothing in memory, the files do
  await k.turn();
  assert.notEqual(k.sha(), before);
});

test("a conflict while bringing main in pushes nothing and opens one prio:0 child, even within the hour (#4954)", async () => {
  const k = kitchen(OLD);
  k.epicClashes();
  looked(k);
  const before = k.sha();
  const issues: Issue[] = [epic];
  await k.turn(issues);
  k.world.now += STALE_AFTER_MS;
  await k.turn(issues);
  assert.equal(k.sha(), before, "nothing pushed");
  assert.deepEqual(k.world.opened.map((one) => one.title), [syncTitle(7, "main")], "the child of the conflict, opened by the stale pass");
  assert.deepEqual(k.world.opened[0]?.labels, ["fire", "prio:0"]);
  await k.turn([epic, { number: 21, title: syncTitle(7, "main"), labels: ["fire", "prio:0"], trusted: true, dependsOn: [], epic: 7 }]);
  assert.equal(k.world.opened.length, 1, "no second child while it is open");
});

test("a run still missing after the merge is logged once for the branch and commit, not on every turn, nor after a restart (#4954)", async () => {
  const k = kitchen(OLD);
  k.world.now += 0;
  await seen(k); // merge by the hourly look; main's workflow is then on the branch
  // Main's workflow lacks the trigger too: the merged commit starts nothing.
  const t = (n: number) => (k.world.now += n);
  const mergedAgain = async () => {
    sh(k.work, "fetch", "-q", "origin");
    sh(k.work, "checkout", "-q", "-B", "epic/7", "origin/epic/7");
    k.commit(".github/workflows/tests.yml", OLD);
    sh(k.work, "push", "-q", "origin", "epic/7");
    sh(k.work, "checkout", "-q", "main");
    k.commit(".github/workflows/tests.yml", OLD);
    sh(k.work, "push", "-q", "origin", "HEAD:main");
  };
  await mergedAgain();
  t(60_000);
  await k.turn(); // first seen
  t(STALE_AFTER_MS);
  await k.turn(); // merge pushed
  const merged = k.sha();
  t(STALE_AFTER_MS);
  await k.turn();
  assert.equal(k.world.logs.filter((line) => /still no run/.test(line)).length, 1, "one line");
  assert.match(k.world.logs.at(-1) ?? "", /merged|still no run/);
  for (let i = 0; i < 5; i++) { t(STALE_AFTER_MS); await k.turn(); } // many turns, and each is a restart: only the state directory is kept
  assert.equal(k.sha(), merged, "no second merge");
  assert.equal(k.world.logs.filter((line) => /still no run/.test(line)).length, 1, "still one line");
  // A new commit on the branch is a new commit: it is told again once.
  sh(k.work, "fetch", "-q", "origin");
  sh(k.work, "checkout", "-q", "-B", "epic/7", "origin/epic/7");
  k.commit("more", "work");
  sh(k.work, "push", "-q", "origin", "epic/7");
  sh(k.work, "checkout", "-q", "main");
  t(60_000);
  await k.turn();
  t(STALE_AFTER_MS);
  await k.turn();
  t(STALE_AFTER_MS);
  await k.turn();
  t(STALE_AFTER_MS);
  await k.turn();
  assert.equal(k.world.logs.filter((line) => /still no run/.test(line)).length, 2, "once per commit");
});

test("a branch with a run for its commit, or whose workflow starts one on a push, is left alone (#4954)", async () => {
  const k = kitchen(OLD);
  await k.turn();
  const sha = k.sha();
  k.world.runs.add(sha); // the run exists
  k.world.now += 3 * STALE_AFTER_MS;
  await k.turn();
  assert.equal(k.sha(), sha);
  assert.deepEqual(k.world.logs, k.world.logs.filter((line) => /merged/.test(line)));
  const n = kitchen(NEW); // the workflow has `epic/**`: its run will come, as before
  await n.turn();
  const nsha = n.sha();
  n.world.now += 3 * STALE_AFTER_MS;
  await n.turn();
  assert.equal(n.sha(), nsha);
  assert.equal(n.world.calls.filter((call) => call.includes("branch=epic/7")).length, 0, "no call about the branch");
});

test("a project with no workflow behaves as before: no call about the branch, nothing merged, nothing logged (#4954)", async () => {
  const k = kitchen(null);
  await k.turn();
  const sha = k.sha();
  for (let i = 0; i < 4; i++) { k.world.now += STALE_AFTER_MS; await k.turn(); }
  assert.equal(k.sha(), sha);
  assert.equal(k.world.calls.filter((call) => call.includes("branch=epic/7")).length, 0);
  assert.deepEqual(k.world.logs.filter((line) => /run/.test(line)), []);
});
