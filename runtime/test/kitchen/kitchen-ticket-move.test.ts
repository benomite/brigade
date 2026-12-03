// The station's start moves the tickets still in a worktree of the clone to ticket repositories, before any cook (#5221).
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { openKitchen, gitCli } from "../../src/kitchen/kitchen.ts";
import { branchOf } from "../../src/kitchen/github.ts";
import { ticketRef } from "../../src/ticket-fetch.ts";
import { AGENT, fakeGh, origin, sh, until, type FakeIssue } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const IDLE = AGENT.replace(` echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work";`, "");

function station(moveTickets: boolean) {
  const { root, clone, agent } = origin();
  writeFileSync(agent, IDLE, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT }, git = gitCli(env, clone), lines: string[] = [];
  const wt = join(root, "wt", "1-github");
  sh(clone, "worktree", "add", "-q", "-b", branchOf(1), wt);
  writeFileSync(join(wt, "b.txt"), "committed\n");
  sh(wt, "add", "-A"); sh(wt, "-c", "user.email=c@k", "-c", "user.name=cook", "commit", "-qm", "work");
  writeFileSync(join(wt, "c.txt"), "left\n");
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git,
    ...(moveTickets ? { moveTickets: { run: git, uploadPack: ["git", "upload-pack"] } } : {}),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { clone, wt, fake, issue, kitchen, lines };
}

test("the station's first turn moves an old worktree aside, keeping its commits and leftovers on the ticket's branch and in the kitchen's reference", async () => {
  const k = station(true);
  await until(() => k.lines.some((line) => line.startsWith("#1 moved")), () => k.kitchen.turn());
  assert.ok(k.lines.some((line) => line.startsWith("#1 moved from a worktree")), k.lines.join("\n"));
  assert.equal(readFileSync(join(`${k.wt}.moved`, "c.txt"), "utf8"), "left\n");
  const ref = sh(k.clone, "rev-parse", ticketRef(1)).trim();
  assert.equal(sh(k.clone, "show", `${ref}:b.txt`), "committed\n");
  assert.equal(sh(k.clone, "show", `${ref}:c.txt`), "left\n");
  // The next prepare (the cook's) continues from the ticket's branch, which holds both.
  await until(() => existsSync(join(k.wt, "c.txt")), () => k.kitchen.turn());
  assert.equal(readFileSync(join(k.wt, "b.txt"), "utf8"), "committed\n");
  assert.equal(readFileSync(join(k.wt, "c.txt"), "utf8"), "left\n");
  assert.equal(sh(k.wt, "branch", "--show-current").trim(), branchOf(1));
});

test("an unreadable worktree parks its ticket at the station's start, with the reason, and keeps its folder", async () => {
  const k = station(true);
  writeFileSync(join(k.wt, ".git"), "gitdir: /nonexistent/place\n");
  await until(() => (k.fake.issues.get(k.issue) as FakeIssue).labels.includes("parked"), () => k.kitchen.turn());
  const ticket = k.fake.issues.get(k.issue) as FakeIssue;
  assert.ok(ticket.labels.includes("parked"), k.lines.join("\n"));
  assert.equal(ticket.labels.includes("parked:chef"), false);
  assert.ok(ticket.comments.some((body) => body.startsWith("Parked for the supervisor: the update could not move")), ticket.comments.join("\n"));
  assert.ok(existsSync(join(k.wt, "b.txt")));
  assert.equal(existsSync(`${k.wt}.moved`), false);
});

test("without the move wired, nothing moves", async () => {
  const k = station(false);
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  assert.equal(existsSync(`${k.wt}.moved`), false);
});
