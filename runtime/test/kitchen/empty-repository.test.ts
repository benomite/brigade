// A project whose repository is empty (no commit): its first ticket is taken, cooked and delivered as a pull request (#5611).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/shared/index.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import { takeFailedReason } from "../../src/shared/take-failed.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { openKitchen, plainGit, plainSandbox } from "../support/plain-kitchen.ts";
import { ticketCooks } from "../../src/repositories/ticket-cook.ts";
import { AGENT, fakeGh, origin, sh, turnsUntil } from "../support/fake-kitchen.ts";

const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };

test("on an empty repository, the first ticket is cooked and delivered as a pull request into the base branch (#5611, 1)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-empty-"));
  const bare = join(root, "origin.git"), clone = join(root, "clone"), agent = join(root, "agent.sh");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  writeFileSync(agent, AGENT, { mode: 0o755 });
  const fake = fakeGh();
  fake.options.origin = bare;
  const issue = fake.add("Add a feature", ["fire"]);
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await turnsUntil(() => fake.prs.length > 0, kitchen.turn).catch((error: Error) => assert.fail(`${error.message}\n${lines.slice(0, 6).join("\n")}`));
  assert.deepEqual(fake.prs.map((pr) => [pr.head, pr.base]), [["cook/1", "main"]], lines.join("\n"));
  assert.ok(lines.includes("#1 delivered"), lines.join("\n"));
  // The base branch got one empty commit, and the cook's branch grows from it.
  assert.equal(sh(bare, "ls-tree", "-r", "--name-only", "main"), "");
  assert.equal(sh(bare, "merge-base", "main", "cook/1"), sh(bare, "rev-parse", "main"));
  assert.match(sh(bare, "ls-tree", "-r", "--name-only", "cook/1"), /feature\.txt/);
  assert.equal(fake.issues.get(issue)?.labels.some((label) => /^try:/.test(label)), false);
  // Then as on any repository: reviewed and merged.
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn).catch(() => assert.fail([...new Set(lines)].join("\n")));
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ") && !line.includes(" its scenarios writer ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
});

test("a repository with branches but none named as the base is never given one: the take fails, saying the base branch is wrong (#5611, 1)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-empty-"));
  const bare = join(root, "origin.git"), clone = join(root, "clone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "master", bare]);
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  sh(clone, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-q", "--allow-empty", "-m", "seed");
  sh(clone, "push", "-q", "origin", "HEAD:master");
  const tickets = ticketCooks({ clone, worktrees: join(root, "wt"), git: gitCli(env, clone), sandbox: plainSandbox, log: () => {} });
  await assert.rejects(tickets.prepare(1, "cook/1", "main"), /its base branch "main" does not exist on the repository: the project's base branch is wrong/);
  assert.equal(sh(bare, "for-each-ref", "--format=%(refname)"), "refs/heads/master\n");
});

test("a take that fails never leaves its ticket in Cooking: it says why on the ticket, counts a try, and is parked for the supervisor after the third (#5611, 2, 3)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  // Every label the kitchen ever puts, so that a `taken` put then taken off within a turn is seen too.
  const added: string[] = [];
  const gh: Gh = (args, input) => (args.includes("--add-label") && added.push(args[args.indexOf("--add-label") + 1] as string), fake.gh(args, input));
  const fatal = "Command failed: git -C /wt/1 checkout --quiet -B cook/1 \nfatal: empty string is not a valid pathspec. please use . instead if you meant to match all paths\n";
  const write: Git = (cwd, args, input) => (args.includes("checkout") ? Promise.reject(new Error(fatal)) : plainGit(cwd, args, input));
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), sandbox: { ...plainSandbox, write },
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  const why = "the kitchen could not prepare the ticket's repository: fatal: empty string is not a valid pathspec. please use . instead if you meant to match all paths";
  for (const tries of [1, 2]) {
    await kitchen.turn();
    const ticket = fake.issues.get(issue);
    assert.deepEqual(ticket?.labels, ["fire", `try:${tries}`], lines.join("\n"));
    assert.equal(ticket?.comments.at(-1), `The take failed (try ${tries}/3): ${why}`);
    assert.equal(takeFailedReason(ticket?.comments.at(-1) ?? ""), why);
  }
  await kitchen.turn();
  const ticket = fake.issues.get(issue);
  assert.ok(ticket?.labels.includes("parked"), (ticket?.labels ?? []).join(","));
  assert.equal(ticket?.comments.at(-1), `Parked for the supervisor: its take failed 3 times. Last reason: ${why}`);
  assert.equal(added.includes("taken"), false, added.join(" "));
  // Parked, it is not taken again.
  await kitchen.turn();
  assert.equal(ticket?.comments.length, 3);
  assert.deepEqual(lines.filter((line) => /take/.test(line)), [`#1 take failed (try 1/3) — ${why}`, `#1 take failed (try 2/3) — ${why}`, `#1 parked for the supervisor after 3 failed takes — ${why}`]);
});
