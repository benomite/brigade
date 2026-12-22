// The delivery that repairs kitchen.json is found even when its head was pushed after the clone's last fetch (#6190).
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { changesSettings } from "../../src/design/settings-of-base.ts";
import { origin } from "../support/fake-kitchen.ts";

test("a head the clone has never fetched is read against the base: its change of kitchen.json is seen (#6190)", async () => {
  const { clone, seed } = origin();
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const sh = (...args: string[]) => execFileSync("git", ["-C", seed, ...args], { stdio: "pipe", env }).toString().trim();
  sh("checkout", "-q", "-b", "cook/1-github");
  mkdirSync(join(seed, ".brigade"));
  writeFileSync(join(seed, ".brigade", "kitchen.json"), '{"reviews":[]}');
  sh("add", ".brigade");
  sh("commit", "-qm", "repair");
  sh("push", "-q", "origin", "cook/1-github");
  const head = sh("rev-parse", "HEAD");
  assert.equal(await changesSettings(gitCli(env, clone), clone, "main", head), true);
  assert.equal(await changesSettings(gitCli(env, clone), clone, "main", "0".repeat(40)), false);
});
