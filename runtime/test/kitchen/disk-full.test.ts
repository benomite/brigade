// A full station disk is the station's fault, not the ticket's (#6143): the kitchen reclaims the stale worktrees and retries, the try counter does not move, nothing is parked.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { isDiskFull } from "../../src/station-disk.ts";
import { openKitchen, plainGit, plainSandbox } from "../support/plain-kitchen.ts";
import { fakeGh, origin } from "../support/fake-kitchen.ts";

const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };

function station(full: (stale: string) => boolean, closedStale = true) {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const old = fake.add("Old", []);
  if (closedStale) fake.issues.get(old)!.closed = true;
  const worktrees = join(root, "wt"), stale = join(worktrees, `${old}-github`);
  mkdirSync(stale, { recursive: true });
  writeFileSync(join(stale, "big"), "x");
  const lines: string[] = [];
  const write: Git = (cwd, args, input) => (args.includes("checkout") && full(stale) ? Promise.reject(new Error(`Command failed: git checkout\nfatal: update_ref failed for ref 'refs/remotes/origin/main': couldn't write '/wt/1-github/.git/refs/remotes/origin/main.lock'\n`)) : plainGit(cwd, args, input));
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees, state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), sandbox: { ...plainSandbox, write },
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { fake, issue, kitchen, lines, stale };
}

test("a lock write failure of a full disk is read as a full disk", () => {
  assert.equal(isDiskFull(new Error("ENOSPC: no space left on device, mkdir '/wt/6139-github'")), true);
  assert.equal(isDiskFull(new Error("fatal: empty string is not a valid pathspec")), false);
});

test("a take that hits a full disk reclaims the worktrees of closed tickets and retries: no try is counted, nothing is parked (#6143)", async () => {
  const s = station((stale) => existsSync(stale));
  await s.kitchen.turn();
  assert.equal(existsSync(s.stale), false, s.lines.join("\n"));
  const ticket = s.fake.issues.get(s.issue);
  assert.deepEqual(ticket?.labels.filter((label) => /^try:|^parked/.test(label)), [], s.lines.join("\n"));
  assert.ok(s.lines.includes(`#${s.issue} taken`), s.lines.join("\n"));
});

test("a disk that stays full is not the ticket's: no try, no park, and one station alarm however many turns pass (#6143)", async () => {
  const s = station(() => true, false);
  for (let i = 0; i < 4; i++) await s.kitchen.turn();
  const ticket = s.fake.issues.get(s.issue);
  assert.deepEqual(ticket?.labels.filter((label) => /^try:|^parked/.test(label)), [], s.lines.join("\n"));
  assert.equal(s.lines.filter((line) => line.startsWith("STATION ALARM")).length, 1, s.lines.join("\n"));
  assert.equal(ticket?.comments.some((body) => /Parked for the supervisor|take failed/.test(body)), false);
});
