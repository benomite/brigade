// A whole ticket through the new kitchen: a real git origin, a fake `gh`
// that holds issues and pull requests in memory, and a fake agent.
import { reviewsOfOldKeys } from "../../src/shared/design/review-file.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { openKitchen, plainGit, plainSandbox } from "../support/plain-kitchen.ts";
import { AGENT, fakeGh, origin, sh, turnsUntil, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";
import { GitTimeout } from "../../src/worktree-git.ts";
import { ENV_GIT } from "../outils.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { riskKitchen, changeOn } from "../support/kitchen-scenes.ts";

// A kitchen on a clone of the fake origin: `agent` launched for every kind with `env`, two places, no supervisor,
// each log line kept in `lines`; `more` adds or replaces options.
const kitchenOn = (on: { gh: Gh; root: string; clone: string; agent: string; env: NodeJS.ProcessEnv; lines: string[] }, more: Partial<Parameters<typeof openKitchen>[0]> = {}) =>
  openKitchen({
    repo: "o/r", base: "main", clone: on.clone, worktrees: join(on.root, "wt"), state: join(on.root, "state"), gh: on.gh, git: gitCli(on.env, on.clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: on.agent, args: [], input, cwd, env: on.env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => on.lines.push(line), ...more,
  });

test("no call of the kitchen's own git has a ticket folder as cwd during a cook's cycle: take, end, delivery, even for a cook that rewrites its own .git (#5218)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  const witness = join(root, "witness"), agent = join(root, "other-agent.sh");
  // At its end the cook points its git at a repository of its own that starts a program of its choice.
  writeFileSync(agent, AGENT.replace("git add feature.txt;", "git add feature.txt; moved=yes;").replace("echo '{", `if [ "$moved" = yes ]; then git config core.fsmonitor "touch ${witness.replaceAll("\\", "/")}"; git config core.hooksPath hooks; fi; echo '{`), { mode: 0o755 });
  const real = gitCli(env, clone), calls: string[] = [];
  const git: Git = (cwd, args, input, bytes) => { calls.push(resolve(cwd)); return real(cwd, args, input, bytes); };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git,
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await turnsUntil(() => lines.includes("#1 delivered"), kitchen.turn);
  assert.ok(lines.includes("#1 delivered"), lines.join("\n"));
  assert.equal(existsSync(join(root, "wt", "1-github", ".git")), true, "a repository of its own");
  assert.ok(calls.length > 0);
  assert.deepEqual(calls.filter((cwd) => cwd !== resolve(clone)), [], "the kitchen's git runs in the clone alone");
  assert.equal(fake.issues.get(issue)?.labels.some((label) => label.startsWith("parked")), false);
  sh(clone, "fetch", "-q", "origin");
  assert.ok(sh(clone, "ls-tree", "--name-only", "origin/cook/1-github").includes("feature.txt"));
  assert.equal(sh(clone, "rev-parse", "refs/brigade/tickets/1"), sh(clone, "rev-parse", "origin/cook/1-github"));
});

test("a cook's end whose git is stopped at its time limit counts no try, parks nothing, and is read again once git answers: its work is delivered (#5100, 3)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  // The cook leaves its work uncommitted; its end commits it, then counts the commits ahead of the base, which is stopped.
  writeFileSync(agent, AGENT.replace(` git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work";`, ""), { mode: 0o755 });
  let stalled = true;
  const write: Git = (cwd, args, input) => (stalled && args.includes("rev-list") ? Promise.reject(new GitTimeout(`git ${args.join(" ")} (in ${cwd}): stopped after 120 s, its time limit`)) : plainGit(cwd, args, input));
  const git = gitCli(env, clone);
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git, sandbox: { ...plainSandbox, write },
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await turnsUntil(() => lines.filter((line) => line.includes("its outcome could not be applied")).length >= 2, kitchen.turn);
  assert.match(lines.find((line) => line.includes("its outcome could not be applied")) ?? "", /^cook-1 ended, its outcome could not be applied — git (?:-c \S+ )*rev-list --count origin\/main\.\.HEAD .*stopped after 120 s, its time limit$/);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.deepEqual(ticket.labels.filter((label) => label.startsWith("try:") || label.startsWith("parked")), [], lines.join("\n"));
  assert.deepEqual(ticket.comments.filter((body) => /sent back|parked/i.test(body)), []);
  assert.equal(existsSync(join(root, "wt", "1-github.broken")), false);
  assert.deepEqual(readdirSync(join(root, "state", "runs")), ["cook-1"]);
  stalled = false;
  await turnsUntil(() => fake.prs.length > 0, kitchen.turn);
  assert.ok(lines.includes("#1 delivered"), lines.join("\n"));
  sh(clone, "fetch", "-q", "origin");
  assert.equal(sh(clone, "show", "origin/cook/1-github:feature.txt").trim(), "work");
  assert.equal(ticket.labels.some((label) => label.startsWith("try:")), false);
});

test("work a cook left and that cannot be committed is sent back, never left out of a delivery (#5078)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  const agent = join(root, "leaving-agent.sh");
  // It commits a first part, stages a second one, and asks for a signature that no program gives.
  writeFileSync(agent, AGENT.replace("git add feature.txt;", `git add feature.txt; moved=yes;`).replace("echo '{", `if [ "$moved" = yes ]; then echo more > more.txt; git add more.txt; git config commit.gpgsign true; git config gpg.program false; fi; echo '{`), { mode: 0o755 });
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
  await turnsUntil(() => lines.some((line) => line.startsWith("#1 sent back") || line === "#1 delivered"), kitchen.turn);
  assert.ok(lines.some((line) => /^#1 sent back — .*could not be committed/.test(line)), lines.join("\n"));
  assert.equal(fake.prs.length, 0);
  assert.equal(readFileSync(join(root, "wt", "1-github", "more.txt"), "utf8").trim(), "more");
  assert.ok(fake.issues.get(issue)?.labels.includes("try:1"));
});

// #5732: a cook whose commit is refused ends its answer with `STUCK:`; its ticket is never parked for the supervisor, its work stays in the worktree.
test("a STUCK: whose work the kitchen cannot commit is sent back to a cook, not parked, and the work stays in the worktree (#5732)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  const agent = join(root, "stuck-agent.sh");
  writeFileSync(agent, AGENT.replace(` git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work";`, ` echo more > more.txt; git add more.txt; git config commit.gpgsign true; git config gpg.program false;`).replace("Done: the work is committed, and this report is long enough to be one", "git commit is refused.\\nSTUCK: please commit my work by hand"), { mode: 0o755 });
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
  await turnsUntil(() => lines.some((line) => line.startsWith("#1 sent back") || line.includes("parked")), kitchen.turn);
  const ticket = fake.issues.get(issue);
  assert.ok(lines.some((line) => /^#1 sent back — .*could not be committed/.test(line)), lines.join("\n"));
  assert.ok(!ticket?.labels.some((one) => one.startsWith("parked")), lines.join("\n"));
  assert.equal(readFileSync(join(root, "wt", "1-github", "more.txt"), "utf8").trim(), "more");
});

test("a ready ticket is taken, cooked, delivered as a pull request, reviewed and merged", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });

  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.equal(sh(clone, "fetch", "-q", "origin") === "" && sh(clone, "ls-tree", "--name-only", "origin/cook/1-github").includes("feature.txt"), true);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
});

test("a PR whose Actions runs are all over while a check suite stays unfinished is merged by the pass once the runs' verdict is read (#5484)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  fake.options.headRuns = [{ id: 7, name: "tests", event: "pull_request", status: "completed", conclusion: "success" }];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [], clock = { t: Date.now() };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock.t, log: (line) => lines.push(line),
  });
  await turnsUntil(() => fake.prs.length > 0, kitchen.turn);
  (fake.prs[0] as FakePr).running = true;
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, async () => { clock.t += 20 * 60_000; await kitchen.turn(); });
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.ok(lines.some((line) => line.includes("verdict from the runs: success")), lines.join("\n"));
});

test("two reviews that never start do not stop a third one, and are tried again 5 minutes later (#5016, 2)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const [first, second, third] = ["First", "Second", "Third"].map((title) => fake.add(title, ["fire"])) as [number, number, number];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let clock = Date.now();
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind === "pass" && [first, second].some((n) => basename(cwd) === `review-${n}-github`)) throw new Error("not a git repository");
      return { command: agent, args: [], input, cwd, env, secrets: {} };
    },
    places: () => 3, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock, log: (line) => lines.push(line),
  });
  const failures = (n: number) => lines.filter((line) => line.startsWith(`review #${n} failed`)).length;
  await turnsUntil(() => fake.issues.get(third)?.closed === true && failures(first) > 0 && failures(second) > 0, kitchen.turn);
  assert.equal(fake.issues.get(third)?.closed, true, lines.join("\n"));
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual([failures(first), failures(second)], [1, 1], "held for 5 minutes");
  clock += 5 * 60_000;
  await kitchen.turn();
  assert.deepEqual([failures(first), failures(second)], [2, 2], "tried again");
  for (const n of [first, second]) assert.deepEqual(fake.issues.get(n)?.labels.filter((label) => /^try:|parked/.test(label)), [], "no try lost");
});

test("the pass reads, never writes, in a fresh repository at the pushed commit, not in the cook's folder, and it is removed when the review ends (#5219)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const seen: Array<{ cwd: string; write: boolean; head: string; tip: string; clean: boolean }> = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, write, _calibration, input) => {
      if (kind === "pass") {
        // The cook's folder holds more than was pushed: an unpushed commit and an uncommitted file.
        const cook = join(root, "wt", `${issue}-github`);
        sh(cook, "-c", "user.email=c@c", "-c", "user.name=c", "commit", "--allow-empty", "-qm", "unpushed");
        writeFileSync(join(cook, "left.txt"), "x");
        seen.push({ cwd, write, head: sh(cwd, "rev-parse", "HEAD").trim(), tip: sh(join(root, "origin.git"), "rev-parse", `refs/heads/cook/${issue}-github`).trim(), clean: sh(cwd, "status", "--porcelain").trim() === "" && !existsSync(join(cwd, "left.txt")) });
      }
      return { command: agent, args: [], input, cwd, env, secrets: {} };
    },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(seen.length, 1);
  assert.equal(seen[0]?.cwd, join(root, "wt", `review-${issue}-github`));
  assert.deepEqual([seen[0]?.write, seen[0]?.head === seen[0]?.tip, seen[0]?.clean], [false, true, true]);
  assert.equal(existsSync(join(root, "wt", `review-${issue}-github`)), false);
  assert.equal(fake.prs[0]?.mergedHead, seen[0]?.tip);
});

test("the kitchen tells the launcher each agent with a worktree has ended, once it has read its result (#4998, 3)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const ended: string[] = [], kinds: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    ended: (kind, cwd) => (kinds.push(`${kind} ${cwd}`), ended.push(cwd)),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.ok(ended.length >= 2, "the cook and the pass");
  assert.deepEqual([...new Set(ended)], [join(root, "wt", "1-github"), join(root, "wt", "review-1-github")]);
  // Each agent ends its own kind's root, never the other's (#5408).
  assert.ok(kinds.includes(`cook ${join(root, "wt", "1-github")}`) && kinds.includes(`pass ${join(root, "wt", "review-1-github")}`), kinds.join("\n"));
});

test("a ready ticket that waits is logged once over several turns, with what it waits for, and again when that changes", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const first = fake.add("First", ["human"]);
  const second = fake.add("Second", ["human"]);
  const waiter = fake.add("Waiter", ["fire"], `Blocked by #${first} and #${second}.`);
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: "true", args: [], input, cwd, env: process.env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual(lines.filter((line) => line.includes("waits for")), [`#${waiter} is ready but waits for #${first}, #${second}`]);
  (fake.issues.get(first) as { closed: boolean }).closed = true;
  await kitchen.turn();
  await kitchen.turn();
  assert.deepEqual(lines.filter((line) => line.includes("waits for")).slice(1), [`#${waiter} is ready but waits for #${second}`]);
});

test("a ticket that waits for its epic's place says which epic it waits for, once, in the kitchen's log (#5020, 1)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const first = fake.add("First epic", ["epic", "prio:1"]);
  const second = fake.add("Second epic", ["epic", "prio:2"]);
  fake.add("A child of the first", ["human"], `Epic: #${first}`);
  fake.add("Another child of the first", ["fire", "prio:1"], `Epic: #${first}`);
  const waiter = fake.add("A child of the second", ["fire", "prio:2"], `Epic: #${second}`);
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: "true", args: [], input, cwd, env: process.env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual(lines.filter((line) => line.includes("waits for")), [`#${waiter} is ready but waits for epic #${first}`]);
  assert.equal(fake.issues.get(waiter)?.labels.includes("taken"), false);
});

test("a ticket the manager gives no usable gesture twice is parked for the supervisor, never for the chef, not handed back to it every turn (#5137, 2)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const agent = join(root, "agent.sh");
  writeFileSync(agent, AGENT, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Something vague", []);
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone: root, agent, env: process.env, lines });
  await turnsUntil(() => fake.issues.get(issue)?.labels.includes("parked") === true, kitchen.turn);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["manager called on #1", "#1 asked of the manager once more — it gave no usable gesture", "manager called on #1", "#1 parked for the supervisor — the manager gave no usable gesture, twice"]);
  assert.equal(fake.issues.get(issue)?.labels.includes("parked:chef"), false);
  assert.match(fake.issues.get(issue)?.comments.at(-1) ?? "", /^Parked for the supervisor: the manager gave no usable gesture for it, twice\. Its last words: none$/);
});

test("a manager that ends while the turn reads GitHub is not called again over it: its answer is read at the next turn (#4967, 6)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  // The manager answers only once told to: the turn after its launch sees it running, then lets it end while it reads GitHub.
  const go = join(root, "go").replaceAll("\\", "/");
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh\ncat >/dev/null\nwhile [ ! -e '${go}' ]; do sleep 0.01; done\necho '{"type":"result","result":"none"}'\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Something vague", []);
  const run = join(root, "state", "runs", "manager");
  const gh: Gh = async (args, input) => {
    if (args[1] === "graphql" && existsSync(join(run, "meta.json")) && !existsSync(join(run, "end.json"))) {
      writeFileSync(go, "");
      for (let i = 0; i < 500 && !existsSync(join(run, "end.json")); i++) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return fake.gh(args, input);
  };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh, root, clone: root, agent, env: process.env, lines });
  await turnsUntil(() => lines.some((line) => line.startsWith("#1 asked")) || lines.filter((line) => line.startsWith("manager called")).length > 1, kitchen.turn, 20);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["manager called on #1", "#1 asked of the manager once more — it gave no usable gesture", "manager called on #1"]);
});

const requests = (ticket: FakeIssue) => ticket.comments.filter((body) => body.startsWith("The pass approves PR #"));
test("a chef's merge answer on a PR parked for a risk zone merges it, with no cook and no new pass, at the very commit the pass judged (#5198, 1)", async () => {
  const { fake, ticket, kitchen, lines, judged } = await riskKitchen();
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(fake.prs[0]?.mergedHead, judged);
  assert.deepEqual(lines, ["#1 merged (PR #100)"]);
  assert.deepEqual(ticket.labels.filter((label) => label === "parked:chef" || label === "approved"), []);
});

test("a chef's merge answer still holds after the branch is brought up to date and passes again: the ticket is not parked again", async () => {
  const { fake, ticket, kitchen, lines, seed } = await riskKitchen();
  writeFileSync(join(seed, "NEWS"), "main moved");
  sh(seed, "add", "NEWS");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "main moves");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  fake.options.failMerges = 1;
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(ticket.labels.includes("parked:chef"), false);
  assert.equal(ticket.comments.filter((body) => body.includes("risk zone")).length, 1);
  assert.deepEqual(lines, [
    "#1 could not be merged as the chef answered, a cook brings it up to date — gh pr merge: the head branch is not up to date with the base branch",
    "#1 taken",
    "#1 delivered",
    "#1 in review (PR #100)",
    "#1 merged (PR #100)",
  ]);
});

test("a kitchen stopped between its request to the chef and its labels puts the labels at its next turn, without asking the chef twice (#4878, 9)", async () => {
  // It stops at the second of its two steps: the first one is done on GitHub.
  let steps = 0;
  const { ticket } = await riskKitchen("", (args) => (args[1] === "comment" || (args[1] === "edit" && args.includes("parked:chef,approved"))) && ++steps === 2);
  assert.equal(steps, 2);
  assert.equal(requests(ticket).length, 1, ticket.comments.join("\n---\n"));
});

test("a branch that moved after the chef's approval is not merged: the pass judges the new version, then the chef is asked again (#4878, 5)", async () => {
  const { fake, ticket, kitchen, lines, seed, clone } = await riskKitchen();
  // A file is added to a risk zone after the chef said merge.
  sh(seed, "fetch", "-q", "origin");
  sh(seed, "checkout", "-q", "-B", "moved", "origin/cook/1-github");
  writeFileSync(join(seed, "feature-two.txt"), "more");
  sh(seed, "add", "feature-two.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "more");
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  await turnsUntil(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
  assert.deepEqual(lines, ["#1 is not the change the chef approved: the pass judges it again", "#1 in review (PR #100)"]);
  assert.equal(requests(ticket).length, 2);
  assert.ok(requests(ticket)[1]?.endsWith(`head=${sh(clone, "rev-parse", "origin/cook/1-github").trim()} images=none change=${changeOn(clone, "cook/1-github", ["feature-two.txt", "feature.txt"])} -->`), requests(ticket)[1] ?? "");
  // The chef approves this change: it is merged.
  ticket.comments.push("Merge.");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("a branch moved after the chef's approval with the same risk-zone change is judged again by the pass, then merged at the commit it judged with no new request (#5198, 2)", async () => {
  const { fake, ticket, kitchen, lines, seed, judged } = await riskKitchen();
  // A file outside the risk zones is added after the chef said merge: a commit the pass never judged.
  sh(seed, "fetch", "-q", "origin");
  sh(seed, "checkout", "-q", "-B", "moved", "origin/cook/1-github");
  writeFileSync(join(seed, "notes.txt"), "more");
  sh(seed, "add", "notes.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "notes");
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  const moved = sh(seed, "rev-parse", "HEAD").trim();
  assert.notEqual(moved, judged);
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.deepEqual(lines, ["#1 is not the change the chef approved: the pass judges it again", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
  assert.equal(fake.prs[0]?.mergedHead, moved);
  assert.equal(requests(ticket).length, 1, ticket.comments.join("\n---\n"));
});

test("a chef's approval of a request posted before #5198, which names no commit, has the pass judge the commit once, then merges it without asking the chef again (#5198, 3)", async () => {
  const { fake, ticket, kitchen, lines, judged } = await riskKitchen();
  const at = ticket.comments.findIndex((body) => body.startsWith("The pass approves PR #"));
  // The request as it was posted then: the merge request's marker, with its change and no commit.
  ticket.comments[at] = (ticket.comments[at] ?? "").replace(/<!-- brigade:review-request judge=chef pr=(\d+) head=[0-9a-f]+ images=none change=(\w+) -->$/, "<!-- brigade:merge-request pr=$1 change=$2 -->");
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.deepEqual(lines, ["#1 is not the change the chef approved: the pass judges it again", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
  assert.equal(fake.prs[0]?.mergedHead, judged);
  assert.equal(requests(ticket).length, 1, ticket.comments.join("\n---\n"));
});

test("a red CI after the chef's merge answer, with no design review, sends the ticket to a cook as main does: no try, no pass; green again with the change the chef approved, it merges (#5105, 2)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen();
  ticket.labels.push("try:2");
  (fake.prs[0] as FakePr).checks = "FAILURE";
  await turnsUntil(() => lines.includes("#1 taken"), kitchen.turn);
  assert.deepEqual(lines, ["#1 taken"]);
  assert.equal(fake.prs[0]?.merged, false);
  assert.deepEqual(ticket.labels.filter((label) => /^try:|^approved$|^in-pass$|^parked/.test(label)), ["try:2"]);
  assert.equal(ticket.comments.some((body) => /^(?:Sent back to a cook|Parked for the supervisor)/.test(body)), false, ticket.comments.join("\n---\n"));
  // The cook's version is green and is the change the chef approved: the pass approves it, and it merges with no new request.
  (fake.prs[0] as FakePr).checks = "SUCCESS";
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.deepEqual(lines, ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
  assert.deepEqual([requests(ticket).length, ticket.comments.some((body) => /^Sent back to a cook/.test(body))], [1, false]);
});

test("a pull request parked for the chef's merge that starts conflicting goes back to a cook, then waits for the chef again once approved (#4492)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Touch a risk zone", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { settings: () => ({ reviews: reviewsOfOldKeys({ risk: ["feature.txt"] }) }) });
  const labels = () => fake.issues.get(issue)?.labels ?? [];

  await turnsUntil(() => labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved"), ["parked:chef", "approved"], lines.join("\n"));
  await kitchen.turn();
  assert.ok(labels().includes("parked:chef"), "a mergeable pull request keeps waiting for the chef");

  (fake.prs[0] as FakePr).conflicting = true;
  await turnsUntil(() => !labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved" || /^try:/.test(l)), []);
  assert.ok(fake.issues.get(issue)?.comments.includes("Sent back to a cook: its branch conflicts with the base branch"));

  (fake.prs[0] as FakePr).conflicting = false;
  await turnsUntil(() => labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved"), ["parked:chef", "approved"], lines.join("\n"));
  assert.equal(fake.prs.length, 1);
  assert.equal(fake.prs[0]?.merged, false);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 sent back — its branch conflicts with the base branch", "#1 taken", "#1 delivered", "#1 in review (PR #100)"]);
});

test("a delivery's report is the body of its pull request, refreshed at each delivery and given to the pass (#4563)", async () => {
  const { root, clone } = origin();
  const passInput = join(root, "pass-input");
  // The cook's last words are its report; the pass keeps the input it was given.
  const agent = join(root, "reporting-agent.sh");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) date +%N > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; n=$(git rev-list --count HEAD); printf '{"type":"result","result":"Criterion 1: served, delivery %s\\\\nToken ghp_secretvalue1234 not shown"}\\n' "$n" ;;
  *"Tu es le **pass**"*) printf '%s' "$input" > "${passInput.replaceAll("\\", "/")}"; echo '{"type":"result","result":"VERDICT: refuse — again"}' ;;
esac
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Report what was removed", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { secrets: { GH_TOKEN: "ghp_secretvalue1234" } });

  await turnsUntil(() => fake.prs.length > 0, kitchen.turn);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\nCriterion 1: served, delivery 2\nToken [secret:GH_TOKEN] not shown\n`, lines.join("\n"));
  await turnsUntil(() => (fake.issues.get(issue)?.comments.length ?? 0) > 0, kitchen.turn);
  assert.match(readFileSync(passInput, "utf8"), /# La description de la PR #100 \(le compte rendu du cook\)\n\nCloses #1\n\nCriterion 1: served, delivery 2\n/);

  await turnsUntil(() => fake.prs[0]?.body?.includes("delivery 3") === true, kitchen.turn);
  assert.equal(fake.prs.length, 1, "the same pull request is kept");
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\nCriterion 1: served, delivery 3\nToken [secret:GH_TOKEN] not shown\n`, lines.join("\n"));
});

async function deliverOnOpenPr(agentResult: string, lossyEdits: boolean, previous = "") {
  const { root, clone } = origin();
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) printf '%s' "$input" > "${join(root, "cook-input").replaceAll("\\", "/")}"; echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; printf '%s\\n' '{"type":"result","result":"${agentResult}"}' ;;
  *"Tu es le **pass**"*) echo '{"type":"result","result":"VERDICT: refuse — again"}' ;;
esac
`, { mode: 0o755 });
  const fake = fakeGh();
  fake.options.lossyEdits = lossyEdits;
  const issue = fake.add("Report it", ["fire"]);
  fake.prs.push({ number: 100, head: `cook/${issue}-github`, checks: "SUCCESS", merged: false, body: `Closes #${issue}\n${previous}` });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { secrets: {} });
  await turnsUntil(() => lines.includes(`#${issue} delivered`), kitchen.turn);
  return { fake, issue, lines, cookInput: readFileSync(join(root, "cook-input"), "utf8") };
}

test("a delivery without a report leaves the PR description as it is and says so on the ticket and in the log (#4574)", async () => {
  const { fake, issue, lines } = await deliverOnOpenPr("done", false);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n`);
  assert.match(fake.issues.get(issue)?.comments.join("\n") ?? "", /delivered without a report .*: the PR description stays as it is/);
  assert.ok(lines.some((line) => line.includes("delivered without a report")), lines.join("\n"));
});

test("a report that does not reach the PR description after `gh pr edit` is said on the ticket (#4574)", async () => {
  const { fake, issue, lines } = await deliverOnOpenPr("Criterion 1: served, with a report long enough to be one", true);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n`);
  assert.match(fake.issues.get(issue)?.comments.join("\n") ?? "", /does not contain the report after `gh pr edit`/);
  assert.ok(lines.some((line) => line.includes("does not contain the report")), lines.join("\n"));
});

test("a ticket sent back once, then twice: each next cook reads the previous description, and each delivery puts its own complete report in the PR (#4920, 1, 2, 6)", async () => {
  const { root, clone } = origin();
  // Each cook keeps its input and reports its whole delivery; the pass refuses, so the ticket comes back.
  const agent = join(root, "complete-agent.sh");
  const inputs = join(root, "cook-input-").replaceAll("\\", "/");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) n=$(git rev-list --count HEAD); printf '%s' "$input" > "${inputs}$n"; date +%N > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; printf '{"type":"result","result":"Criterion 1: served, complete report of delivery %s\\\\nCriterion 2: capture kept from the delivery before"}\\n' "$n" ;;
  *"Tu es le **pass**"*) echo '{"type":"result","result":"VERDICT: refuse — the report is incomplete"}' ;;
esac
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Report it whole", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { secrets: {} });
  const report = (n: number) => `Criterion 1: served, complete report of delivery ${n}\nCriterion 2: capture kept from the delivery before`;
  const first = readFileSync(new URL("../../../agents/kitchen/cook.md", import.meta.url), "utf8").slice(0, 60);
  const again = readFileSync(new URL("../../../agents/kitchen/cook-again.md", import.meta.url), "utf8").replace("{{pr}}", "100");
  for (const n of [1, 2, 3]) {
    await turnsUntil(() => fake.prs[0]?.body === `Closes #${issue}\n\n${report(n)}\n`, kitchen.turn, 20);
    assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\n${report(n)}\n`, lines.join("\n"));
    const input = readFileSync(`${inputs}${n}`, "utf8");
    assert.ok(input.startsWith(first));
    if (n === 1) assert.doesNotMatch(input, /# Le compte rendu de la livraison précédente/);
    else assert.ok(input.endsWith(`${again}\n\n\`\`\`\`\n${report(n - 1)}\n\`\`\`\``), input);
  }
  assert.equal(fake.prs.length, 1, "the same pull request is kept");
});

test("a cook sent back that ends with no report leaves the previous description, and the ticket says so (#4920, 3)", async () => {
  const { fake, issue, lines, cookInput } = await deliverOnOpenPr("fixed", false, "\nCriterion 1: served, the capture is docs/captures/1/before.png\n");
  assert.match(cookInput, /````\nCriterion 1: served, the capture is docs\/captures\/1\/before\.png\n````$/);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\nCriterion 1: served, the capture is docs/captures/1/before.png\n`);
  assert.match(fake.issues.get(issue)?.comments.join("\n") ?? "", /delivered without a report \(5 characters\): the PR description stays as it is/);
  assert.ok(lines.some((line) => line.includes("delivered without a report")), lines.join("\n"));
});

test("a red delivery goes back to a cook with the last lines of its failing check's log, secrets masked", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["in-pass"]);
  const log = Array.from({ length: 60 }, (_, i) => `tests\tRun tests\t2026-11-26T10:00:00Z line ${i + 1}`);
  log[58] = "tests\tRun tests\tnot ok 3 - token ghp_secretvalue1234 rejected";
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "FAILURE", merged: false, log: `${log.join("\n")}\n` });
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone: root,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(process.env, root),
    launch: () => {
      throw new Error("no agent is launched");
    },
    places: () => 2,
    secrets: { GH_TOKEN: "ghp_secretvalue1234" },
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  await kitchen.turn();
  const comment = fake.issues.get(issue)?.comments.at(-1) ?? "";
  assert.match(comment, /^Sent back to a cook \(try 1\/3\): the CI is red: tests/);
  assert.match(comment, /#### tests/);
  assert.match(comment, /line 60\n````$/);
  assert.match(comment, /2026-11-26T10:00:00Z line 21\n/);
  assert.doesNotMatch(comment, /line 20\n/);
  assert.doesNotMatch(comment, /Run tests\t/);
  assert.match(comment, /token \[secret:GH_TOKEN\] rejected/);
  assert.doesNotMatch(comment, /ghp_secretvalue1234/);
  assert.deepEqual(fake.issues.get(issue)?.labels, ["try:1"]);
});

test("a ticket refused for the third time is parked for the supervisor, never for the chef (#4600)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["in-pass", "try:2"]);
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "FAILURE", merged: false, log: "tests\tRun tests\tnot ok\n" });
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root),
    launch: () => {
      throw new Error("no agent is launched");
    },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await kitchen.turn();
  const ticket = fake.issues.get(issue);
  assert.ok(ticket?.labels.includes("parked"), (ticket?.labels ?? []).join(","));
  assert.ok(!ticket?.labels.includes("parked:chef"));
  assert.match(ticket?.comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: the CI is red: tests/);
});

test("the supervisor is given main's last tests conclusion, the last merge time and each parked ticket's last comment (#4600)", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const agent = join(root, "agent.sh");
  writeFileSync(agent, AGENT, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Looping", ["parked"]);
  (fake.issues.get(issue) as FakeIssue).comments.push("Sent back", "Parked for the supervisor: refused 3 times. Last reason: no PR description");
  let given = "";
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, root),
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind === "supervisor") given = input;
      return { command: agent, args: [], input, cwd, env: process.env, secrets: {} };
    },
    places: () => 2, supervisorEveryMs: 0, log: () => {},
  });
  await kitchen.turn();
  assert.match(given, /tests \(workflow_dispatch\) : failure à 2026-11-27T12:00:00Z/);
  assert.match(given, /dernière fusion : 2026-11-27T11:00:00Z/);
  assert.match(given, /#1: Parked for the supervisor: refused 3 times\. Last reason: no PR description/);
  assert.doesNotMatch(given, /#1: Sent back/);
});

test("a pass that ends while the CI's workflow still runs does not merge: the PR waits for the next pass, once the workflow is over (#4589)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let passes = 0;
  const ended = join(root, "first-pass-ended");
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    // While the first pass reads, the workflow plans jobs that do not exist yet: every check so far is green.
    // The first pass touches a file when it ends, so the test waits for that, not for the clock.
    launch: (kind: Kind, cwd, _write, _calibration, input) => {
      if (kind !== "pass" || passes++ > 0) return { command: agent, args: [], input, cwd, env, secrets: {} };
      for (const pr of fake.prs) pr.running = true;
      return { command: "/bin/sh", args: ["-c", `"${agent}"; touch "${ended}"`], input, cwd, env, secrets: {} };
    },
    places: () => 2,
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  await turnsUntil(() => existsSync(ended), kitchen.turn);
  // The file is touched before the process exits (on Windows the kitchen can still see it running): wait until the kitchen has judged that pass, still under a running workflow.
  await turnsUntil(() => !existsSync(join(root, "state", "runs", `pass-${issue}`)), kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, false, lines.join("\n"));
  assert.equal(passes, 1);
  assert.ok(fake.issues.get(issue)?.labels.includes("in-pass"));
  for (const pr of fake.prs) pr.running = false;
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.equal(passes, 2);
});

test("a child is cooked from its epic's branch, its PR goes into it, and once merged it is closed (#4699)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen("Epic: #7");
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.base, "epic/7", lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, true);
  assert.equal(ticket.comments.at(-1), "Merged into epic/7: ships with #7.");
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
});

test("a child PR touching a risk path is merged without the chef: its risk zones are judged at the epic's PR (#4699)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen("Epic: #7");
  await turnsUntil(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(ticket.labels.includes("parked:chef"), false);
});

test("an in-pass epic whose PR conflicts with main gets one child, and nothing else while it is open (#4701)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const epic = fake.add("Big thing", ["epic", "in-pass", "prio:1"]);
  fake.options.epicBranches.push(epic);
  fake.prs.push({ number: 50, head: `epic/${epic}`, checks: "SUCCESS", merged: false, base: "main", conflicting: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { places: () => 0 });
  await kitchen.turn();
  await kitchen.turn();
  const children = [...fake.issues.values()].filter((one) => one.number !== epic);
  assert.equal(children.length, 1, lines.join("\n"));
  assert.match(children[0]?.body ?? "", new RegExp(`^Epic: #${epic}\\n\\n.*conflicts with main`));
});


test("a step before the decision that throws every turn (an unreadable no-ci.json) is logged and never keeps a ready ticket from being taken (#5915)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
  mkdirSync(join(root, "state"), { recursive: true });
  writeFileSync(join(root, "state", "no-ci.json"), "{ not json");
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.ok(lines.some((line) => /^the pull requests without a CI could not be watched — /.test(line)), lines.join("\n"));
});

test("eight open unparked fire + prio:2 + triage tickets with model, effort and spent labels, no agent, no open PR: a cook is launched on the first (#5925)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const labels = ["fire", "prio:2", "triage", "model:sonnet", "effort:medium", "spent:2"];
  const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, labels));
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
  await turnsUntil(() => numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), kitchen.turn);
  assert.ok(numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), lines.join("\n"));
});

test("a ready ticket the idle kitchen holds says the exact reason in a comment on it, once (#5927)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const held = fake.add("Held", ["fire", "prio:2", "triage", "model:sonnet", "effort:medium", "human"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
  await kitchen.turn(); await kitchen.turn();
  const said = fake.issues.get(held)?.comments ?? [];
  assert.equal(said.length, 1, lines.join("\n"));
  assert.match(said[0] ?? "", /^The kitchen holds this ticket, no cook takes it: it carries `human`: it waits for a person\./);
});

test("fire tickets of an epic that waits only for the chef (approved, mergeable) are taken, no agent running; so are those of an unparked epic (#5927)", async () => {
  const { root, clone, agent } = origin();
  const labels = ["fire", "prio:2", "triage", "model:sonnet", "effort:medium"];
  for (const epicLabels of [["epic", "prio:2", "parked:chef", "approved"], ["epic", "prio:2"]] as string[][]) {
    const fake = fakeGh();
    const epic = fake.add("Phase 2", epicLabels);
    const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, labels, `Epic: #${epic}`));
    const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
    const lines: string[] = [];
    const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines });
    const started = () => numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true);
    await turnsUntil(started, kitchen.turn);
    assert.ok(started(), `${epicLabels.join(",")}\n${lines.join("\n")}`);
  }
});

test("a take that fails every turn (a temporary error on `taken`) is said on the ticket after three turns, once, and read in the supervisor's reasons (#5961)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const top = fake.add("Top", ["fire", "prio:1", "triage", "model:sonnet", "effort:medium", "spent:2"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const gh: typeof fake.gh = async (args, input) => {
    if (args.includes("--add-label") && args[args.indexOf("--add-label") + 1] === "taken") throw new Error("gh: HTTP 502");
    return fake.gh(args, input);
  };
  const kitchen = kitchenOn({ gh, root, clone, agent, env, lines });
  for (let i = 0; i < 5; i++) await kitchen.turn();
  const said = (fake.issues.get(top)?.comments ?? []).filter((body) => body.includes("fails, no cook starts"));
  assert.equal(said.length, 1, lines.join("\n"));
  assert.match(said[0] ?? "", /^The kitchen tries to take this ticket and fails, no cook starts: gh: HTTP 502\./);
});

test("the supervisor's input names a take that fails every turn, though the ticket is decided for a take in that turn (#5961)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const top = fake.add("Top", ["fire", "prio:1", "triage", "model:sonnet", "effort:medium", "spent:2"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const gh: typeof fake.gh = async (args, input) => {
    if (args.includes("--add-label") && args[args.indexOf("--add-label") + 1] === "taken") throw new Error("gh: HTTP 502");
    return fake.gh(args, input);
  };
  const lines: string[] = [], supervisors: string[] = [];
  let clock = 1_000_000;
  const kitchen = kitchenOn({ gh, root, clone, agent, env, lines }, {
    now: () => clock, supervisorEveryMs: 1000,
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "supervisor") supervisors.push(input ?? ""); return kind === "supervisor" ? { command: process.execPath, args: ["-e", "setTimeout(() => {}, 900)"], input, cwd, env, secrets: {} } : { command: agent, args: [], input, cwd, env, secrets: {} }; },
  });
  // A supervisor run lasts several turns, as on Windows: the count in the reason keeps rising, so any count from 3 on is the reason.
  const stuck = /its take failed (\d+) turns in a row/;
  const stuckFor = (input: string) => Number(stuck.exec(input)?.[1] ?? 0);
  const named = () => supervisors.some((input) => input.includes(`#${top} `) && stuckFor(input) >= 3);
  await turnsUntil(named, async () => { await kitchen.turn(); clock += 5000; }, 200);
  assert.ok(supervisors.some((input) => input.includes(`#${top} `) && stuckFor(input) >= 3 && input.includes(" turns in a row: gh: HTTP 502")), `${supervisors.length} supervisors\n${lines.join("\n")}`);
});

test("a secret in the error of a stuck take reaches neither the ticket comment nor the supervisor's input (#5961)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const top = fake.add("Top", ["fire", "prio:1", "triage", "model:sonnet", "effort:medium", "spent:2"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const gh: typeof fake.gh = async (args, input) => {
    if (args.includes("--add-label") && args[args.indexOf("--add-label") + 1] === "taken") throw new Error("gh: HTTP 502 with hunter2-secret");
    return fake.gh(args, input);
  };
  const lines: string[] = [], supervisors: string[] = [];
  let clock = 1_000_000;
  const kitchen = kitchenOn({ gh, root, clone, agent, env, lines }, {
    now: () => clock, supervisorEveryMs: 1000, secrets: { TOKEN: "hunter2-secret" },
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "supervisor") supervisors.push(input ?? ""); return { command: agent, args: [], input, cwd, env, secrets: {} }; },
  });
  // A supervisor run lasts longer on Windows: the turns go on until one launched after the third failed take has read the reason.
  const stuck = /its take failed (\d+) turns in a row/;
  const stuckFor = (input: string) => Number(stuck.exec(input)?.[1] ?? 0);
  const named = () => supervisors.some((input) => input.includes(`#${top} `) && stuckFor(input) >= 3);
  await turnsUntil(named, async () => { await kitchen.turn(); clock += 5000; }, 200);
  const said = (fake.issues.get(top)?.comments ?? []).filter((body) => body.includes("fails, no cook starts"));
  assert.equal(said.length, 1, lines.join("\n"));
  assert.ok(supervisors.some((input) => stuckFor(input) >= 3), lines.join("\n"));
  assert.ok(!said.join("\n").includes("hunter2-secret") && !supervisors.some((input) => input.includes("hunter2-secret")));
});

test("open unparked fire tickets, no agent, no PR: a cook is launched though a step before the decision is stopped at its git time limit every turn (#5977)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const epic = fake.add("An epic", ["epic", "prio:1", "in-pass"]);
  fake.options.epicBranches.push(epic);
  const labels = ["fire", "prio:2", "triage", "model:sonnet", "effort:medium", "spent:2"];
  const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, labels));
  const env = { ...ENV_GIT };
  const stalled: Git = (cwd, args, input) => (args.some((arg) => arg.includes(`epic/${epic}`) || arg.includes(`epic-${epic}`)) ? Promise.reject(new GitTimeout(`git ${args.join(" ")}: stopped after 120 s, its time limit`)) : gitCli(env, clone)(cwd, args, input));
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { git: stalled });
  await turnsUntil(() => numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), kitchen.turn);
  assert.ok(numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), lines.join("\n"));
});

test("open unparked fire tickets with prio and spent labels, no agent, no PR: a cook is launched in the first turn though an epic's upkeep is stopped at its git time limit (#6023)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const epic = fake.add("An epic", ["epic", "prio:1"]);
  fake.options.epicBranches.push(epic);
  const numbers = Array.from({ length: 8 }, (_, i) => fake.add(`Ticket ${i + 1}`, ["fire", "prio:2", "triage", "spent:2"]));
  const env = { ...ENV_GIT };
  let fetches = 0; // the three upkeep steps of the epic branches fetch first; the take's own fetch then answers
  const stalled: Git = (cwd, args, input) => (args.includes("--prune") && fetches++ < 3 ? Promise.reject(new GitTimeout(`git ${args.join(" ")}: stopped after 120 s, its time limit`)) : gitCli(env, clone)(cwd, args, input));
  const lines: string[] = [];
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, { git: stalled });
  await kitchen.turn();
  assert.ok(numbers.some((n) => fake.issues.get(n)?.labels.includes("taken") || fake.issues.get(n)?.closed === true), lines.join("\n"));
  assert.ok(lines.some((line) => /the epic branches could not be kept green — .*time limit/.test(line)), lines.join("\n"));
});

test("an in-pass ticket with a green, conflict-free PR gets its pass while a cook for another ticket is running (#6128)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const [first, second] = [fake.add("First", ["fire", "prio:1"]), fake.add("Second", ["fire", "prio:2"])] as [number, number];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [], slow = join(root, "slow-agent.sh");
  writeFileSync(slow, "#!/bin/sh\nsleep 30\n", { mode: 0o755 });
  const kitchen = kitchenOn({ gh: fake.gh, root, clone, agent, env, lines }, {
    places: () => 2,
    launch: (kind: Kind, cwd, _write, _calibration, input) => ({ command: kind === "cook" && basename(cwd) === `${second}-github` ? slow : agent, args: [], input, cwd, env, secrets: {} }),
  });
  await turnsUntil(() => lines.includes(`#${first} in review (PR #100)`) || fake.issues.get(first)?.closed === true, kitchen.turn);
  assert.ok(lines.includes(`#${second} taken`), lines.join("\n"));
  assert.ok(lines.includes(`#${first} in review (PR #100)`), lines.join("\n"));
});
