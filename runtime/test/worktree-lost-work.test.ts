// A broken worktree inside another repository is read as that repository, so a cook's work looks like "nothing delivered" (#5002).
// Real git repositories in a temporary directory: no real ticket, branch or worktree is touched.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../src/kitchen/kitchen.ts";
import { lostWork, ownCheckout } from "../src/worktree-repair.ts";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8" }).trim();
const gitIn = (clone: string) => gitCli(env, clone);

// Broken: its git entry and its `.git` file are gone, so git climbs to the clone around it. The worktree sits inside the clone, as the kitchen's do inside their repository.
function setup() {
  const root = mkdtempSync(join(tmpdir(), "lost-work-"));
  const origin = join(root, "origin.git"), clone = join(root, "clone"), wt = join(clone, ".wt", "1");
  sh(root, "init", "--bare", "-b", "main", origin);
  sh(root, "clone", "-q", origin, clone);
  writeFileSync(join(clone, "a.txt"), "a\n");
  sh(clone, "add", "-A"); sh(clone, "commit", "-qm", "init"); sh(clone, "push", "-q", "origin", "main");
  sh(clone, "worktree", "add", "-q", "-b", "cook/1", wt, "origin/main");
  const commit = (name: string) => { writeFileSync(join(wt, name), name); sh(wt, "add", "-A"); sh(wt, "commit", "-qm", name); };
  const breakIt = () => { rmSync(join(clone, ".git", "worktrees"), { recursive: true }); rmSync(join(wt, ".git")); };
  return { clone, wt, commit, breakIt };
}

test("a worktree whose entry is gone, inside the clone, is not the ticket's own checkout; a sound one is", async () => {
  const t = setup();
  assert.equal(await ownCheckout(gitIn(t.clone), t.wt), true);
  t.breakIt();
  assert.equal(sh(t.wt, "rev-parse", "--abbrev-ref", "HEAD"), "main", "git still reads the folder, as the clone");
  assert.equal(await ownCheckout(gitIn(t.clone), t.wt), false);
});

test("broken, with a commit only on the local branch: the refusal does not count", async () => {
  const t = setup();
  t.commit("work.txt");
  t.breakIt();
  assert.equal(await lostWork(gitIn(t.clone), t.clone, t.wt, "cook/1", "main"), true);
});

test("broken, the local branch holding more than its published one: the refusal does not count", async () => {
  const t = setup();
  t.commit("one.txt");
  sh(t.wt, "push", "-q", "origin", "cook/1");
  t.commit("two.txt");
  t.breakIt();
  assert.equal(await lostWork(gitIn(t.clone), t.clone, t.wt, "cook/1", "main"), true);
});

test("a sound worktree that delivered nothing still counts", async () => {
  const t = setup();
  assert.equal(await lostWork(gitIn(t.clone), t.clone, t.wt, "cook/1", "main"), false);
});

test("a sound worktree with unpublished work still counts: only a broken one is excused", async () => {
  const t = setup();
  t.commit("work.txt");
  assert.equal(await lostWork(gitIn(t.clone), t.clone, t.wt, "cook/1", "main"), false);
});

test("broken, with no unpublished work (nothing on the branch, or all published): the refusal counts", async () => {
  const t = setup();
  t.breakIt();
  assert.equal(await lostWork(gitIn(t.clone), t.clone, t.wt, "cook/1", "main"), false, "the branch is the target's");
  const u = setup();
  u.commit("work.txt");
  sh(u.wt, "push", "-q", "origin", "cook/1");
  u.breakIt();
  assert.equal(await lostWork(gitIn(u.clone), u.clone, u.wt, "cook/1", "main"), false, "published already");
  const v = setup();
  v.breakIt();
  assert.equal(await lostWork(gitIn(v.clone), v.clone, v.wt, "cook/404", "main"), false, "no such branch");
});
