// The review's reset never drops a local commit that is on no other branch (#5053). Real git repositories in a temporary directory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../src/kitchen/kitchen.ts";
import { resetToPublished } from "../src/worktree-repair.ts";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { env, encoding: "utf8" }).trim();
const gitIn = (clone: string) => gitCli(env, clone);

function setup() {
  const root = mkdtempSync(join(tmpdir(), "reset-pub-"));
  const origin = join(root, "origin.git"), clone = join(root, "clone"), wt = join(root, "wt");
  sh(root, "init", "--bare", "-b", "main", origin);
  sh(root, "clone", "-q", origin, clone);
  const commit = (dir: string, name: string) => { writeFileSync(join(dir, name), name); sh(dir, "add", "-A"); sh(dir, "commit", "-qm", name); };
  commit(clone, "a.txt"); sh(clone, "push", "-q", "origin", "main");
  sh(clone, "worktree", "add", "-q", "-b", "cook/1", wt, "origin/main");
  commit(wt, "one.txt"); sh(wt, "push", "-q", "origin", "cook/1");
  sh(clone, "fetch", "-q");
  return { clone, wt, origin, commit };
}

test("a local commit after the published branch is published, not lost by the reset", async () => {
  const t = setup();
  t.commit(t.wt, "two.txt");
  const local = sh(t.wt, "rev-parse", "HEAD");
  await resetToPublished(gitIn(t.clone), t.wt, "cook/1");
  assert.equal(sh(t.origin, "rev-parse", "cook/1"), local);
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), local);
});

test("a local commit with the published branch moved elsewhere: nothing is reset, both commits are returned", async () => {
  const t = setup();
  const before = sh(t.wt, "rev-parse", "HEAD~0");
  sh(t.wt, "reset", "-q", "--hard", "origin/main"); t.commit(t.wt, "other.txt");
  const local = sh(t.wt, "rev-parse", "HEAD");
  const moved = await resetToPublished(gitIn(t.clone), t.wt, "cook/1");
  assert.deepEqual(moved, { local, remote: before });
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), local);
  assert.equal(sh(t.origin, "rev-parse", "cook/1"), before);
});

test("nothing unpublished: the worktree is exactly the published delivery", async () => {
  const t = setup();
  await resetToPublished(gitIn(t.clone), t.wt, "cook/1");
  assert.equal(sh(t.wt, "rev-parse", "HEAD"), sh(t.origin, "rev-parse", "cook/1"));
});
