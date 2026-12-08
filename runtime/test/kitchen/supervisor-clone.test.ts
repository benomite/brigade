// The supervisor's current directory is the kitchen's clone: it starts each pass on origin/main (#5473).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("a supervisor pass starts with its working copy on origin/main, though the clone was months behind (#5473)", async () => {
  const { root, clone, seed } = origin();
  writeFileSync(join(seed, "ci.yml"), "on: workflow_dispatch\n");
  sh(seed, "add", "ci.yml");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "later");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  const stale = sh(clone, "rev-parse", "HEAD").trim();
  writeFileSync(join(clone, "README"), "dirty");
  const seen: { head: string; file: string; ahead: string }[] = [], lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fakeGh().gh, git: gitCli({ ...ENV_GIT }, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind === "supervisor") { sh(cwd, "fetch", "-q", "origin"); seen.push({ head: sh(cwd, "rev-parse", "HEAD").trim(), file: readFileSync(join(cwd, "ci.yml"), "utf8"), ahead: sh(cwd, "rev-list", "--count", "HEAD..origin/main").trim() }); }
      return { command: "true", args: [], input, cwd, env: process.env, secrets: {} };
    },
    places: () => 2, supervisorEveryMs: 0, log: (line) => lines.push(line),
  });
  await kitchen.turn();
  assert.equal(seen.length, 1, lines.join("\n"));
  assert.notEqual(seen[0]?.head, stale);
  assert.equal(seen[0]?.head, sh(clone, "rev-parse", "origin/main").trim());
  assert.equal(seen[0]?.ahead, "0");
  assert.equal(seen[0]?.file, "on: workflow_dispatch\n");
  assert.equal(readFileSync(join(clone, "README"), "utf8"), "hi");
});

test("a clone that cannot be refreshed is said in the log and the pass still starts (#5473)", async () => {
  const { root, clone } = origin();
  const lines: string[] = [];
  let launched = 0;
  const real = gitCli({ ...ENV_GIT }, clone);
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fakeGh().gh,
    git: (cwd, args, input, bytes) => (args[0] === "fetch" ? Promise.reject(new Error("no network")) : real(cwd, args, input, bytes)),
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "supervisor") launched++; return { command: "true", args: [], input, cwd, env: process.env, secrets: {} }; },
    places: () => 2, supervisorEveryMs: 0, log: (line) => lines.push(line),
  });
  await kitchen.turn();
  assert.equal(launched, 1, lines.join("\n"));
  assert.ok(lines.some((line) => line.includes("clone not refreshed") && line.includes("no network")), lines.join("\n"));
});
