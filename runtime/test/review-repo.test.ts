// The pass's own repository (#5219): exactly the pushed commit, whatever the cook's folder holds, removed when the review ends.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../src/kitchen/kitchen.ts";
import { reviewRepos } from "../src/review-repo.ts";
import { origin, sh } from "./support/fake-kitchen.ts";
import { ENV_GIT } from "./outils.ts";

const setup = () => {
  const { root, clone, seed } = origin();
  const worktrees = join(root, "wt"), git = gitCli({ ...ENV_GIT }, clone);
  sh(seed, "checkout", "-q", "-b", "cook/1-github");
  writeFileSync(join(seed, "feature.txt"), "pushed\n");
  sh(seed, "add", "-A"); sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "pushed");
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  return { clone, worktrees, seed, pushed: sh(seed, "rev-parse", "HEAD").trim(), repos: reviewRepos({ git, clone, worktrees }), git };
};

test("the review repository is exactly the pushed commit, though the cook's folder holds other commits and uncommitted changes", async () => {
  const t = setup();
  const cook = join(t.worktrees, "1-github");
  await t.git(t.clone, ["fetch", "-q", "origin"]);
  await t.git(t.clone, ["worktree", "add", "-q", "-b", "cook/1-github", cook, "origin/cook/1-github"]);
  writeFileSync(join(cook, "feature.txt"), "a later commit\n");
  sh(cook, "-c", "user.email=c@c", "-c", "user.name=c", "commit", "-qam", "unpushed");
  writeFileSync(join(cook, "feature.txt"), "uncommitted\n");
  writeFileSync(join(cook, "scratch.txt"), "x");

  const folder = await t.repos.open(1, "cook/1-github");
  assert.notEqual(folder, cook);
  assert.equal(sh(folder, "rev-parse", "HEAD").trim(), t.pushed);
  assert.equal(await t.repos.head(folder), t.pushed);
  assert.equal(readFileSync(join(folder, "feature.txt"), "utf8"), "pushed\n");
  assert.equal(existsSync(join(folder, "scratch.txt")), false);
  assert.equal(sh(folder, "status", "--porcelain").trim(), "");
  assert.equal(sh(folder, "rev-parse", "--abbrev-ref", "HEAD").trim(), "cook/1-github");
  // Its own repository: not a worktree of the clone, objects borrowed.
  assert.equal(existsSync(join(folder, ".git", "objects", "info", "alternates")), true);
  assert.equal(sh(folder, "rev-parse", "--git-common-dir").trim(), ".git");
  // The cook's folder is as the cook left it.
  assert.equal(readFileSync(join(cook, "feature.txt"), "utf8"), "uncommitted\n");

  // A review again, after the branch moved: the new commit, the old folder replaced.
  writeFileSync(join(t.seed, "feature.txt"), "second\n");
  sh(t.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qam", "second"); sh(t.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  assert.equal(await t.repos.open(1, "cook/1-github"), folder);
  assert.equal(sh(folder, "rev-parse", "HEAD").trim(), sh(t.seed, "rev-parse", "HEAD").trim());
});

test("the review folder is removed once the review ends, with the base folder its proof was made in (#6145); a cook's folder and any other path are left alone", async () => {
  const t = setup();
  const folder = await t.repos.open(1, "cook/1-github"), cook = join(t.worktrees, "1-github");
  await t.git(t.clone, ["fetch", "-q", "origin"]);
  const base = await t.repos.kitchenFolder(1, "main"), other = await t.repos.kitchenFolder(2, "main");
  t.repos.close(cook); t.repos.close(t.clone); t.repos.close(join(t.worktrees, "review-1-github", ".."));
  assert.equal(existsSync(folder), true);
  assert.equal(existsSync(t.clone), true);
  assert.equal(existsSync(base), true);
  t.repos.close(folder);
  assert.equal(existsSync(folder), false);
  assert.equal(existsSync(`${folder}.commit`), false);
  assert.equal(existsSync(base), false, "the proof's base folder of the ticket goes with its review");
  assert.equal(existsSync(other), true, "another ticket's is kept");
  // A base folder gone from under git is a stale worktree entry: the next one is made all the same.
  assert.equal(await t.repos.kitchenFolder(1, "main"), base);
});

test("a branch that is not pushed makes no folder", async () => {
  const t = setup();
  await assert.rejects(t.repos.open(2, "cook/2-github"));
  assert.equal(existsSync(join(t.worktrees, "review-2-github")), false);
});

test("the kitchen's own folder is a worktree of the clone on the pushed branch, made again each time", async () => {
  const t = setup();
  await t.git(t.clone, ["fetch", "-q", "origin"]);
  const folder = await t.repos.kitchenFolder(1, "cook/1-github");
  assert.equal(sh(folder, "rev-parse", "HEAD").trim(), t.pushed);
  writeFileSync(join(folder, "junk"), "x");
  assert.equal(await t.repos.kitchenFolder(1, "cook/1-github"), folder);
  assert.equal(existsSync(join(folder, "junk")), false);
});
