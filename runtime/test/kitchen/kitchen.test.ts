// A whole ticket through the new kitchen: a real git origin, a fake `gh`
// that holds issues and pull requests in memory, and a fake agent.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { openKitchen, gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { gestures } from "../../src/kitchen/github.ts";
import { AGENT, fakeGh, origin, sh, until, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";
import { applyAgentActions } from "../../src/kitchen/agents.ts";
import { answerBody, readRequest, type ReviewRequest } from "../../src/design/review-file.ts";
import { GitTimeout } from "../../src/worktree-git.ts";
import { ENV_GIT } from "../outils.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

test("a cook whose worktree no longer names the clone: nothing it names is started, and its work is delivered (#5078)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  const witness = join(root, "witness"), agent = join(root, "other-agent.sh");
  writeFileSync(agent, AGENT.replace("git add feature.txt;", "git add feature.txt; moved=yes;").replace("echo '{", `if [ "$moved" = yes ]; then git init -q --bare own; git config --file own/config core.bare false; printf '#!/bin/sh\\ntouch "${witness.replaceAll("\\", "/")}"\\n' > own/run.sh; chmod +x own/run.sh; git config --file own/config core.fsmonitor "$PWD/own/run.sh"; echo "gitdir: $PWD/own" > .git; fi; echo '{`), { mode: 0o755 });
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(existsSync(witness), false, lines.join("\n"));
  assert.ok(lines.some((line) => line.includes("its worktree is broken")), lines.join("\n"));
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  sh(clone, "fetch", "-q", "origin");
  assert.ok(sh(clone, "ls-tree", "--name-only", "origin/cook/1-github").includes("feature.txt"));
});

test("a cook's end whose git is stopped at its time limit counts no try, parks nothing, and is read again once git answers: its work is delivered (#5100, 3)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  // The cook leaves its work uncommitted; its end commits it, then counts the commits ahead of the base, which is stopped.
  writeFileSync(agent, AGENT.replace(` git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work";`, ""), { mode: 0o755 });
  const real = gitCli(env, clone);
  let stalled = true;
  const git: Git = (cwd, args, input) => (stalled && cwd !== clone && args[0] === "rev-list" ? Promise.reject(new GitTimeout(`git ${args.join(" ")} (in ${cwd}): stopped after 120 s, its time limit`)) : real(cwd, args, input));
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git,
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await until(() => lines.filter((line) => line.includes("its outcome could not be applied")).length >= 2, kitchen.turn);
  assert.match(lines.find((line) => line.includes("its outcome could not be applied")) ?? "", /^cook-1 ended, its outcome could not be applied — git rev-list --count origin\/main\.\.HEAD .*stopped after 120 s, its time limit$/);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.deepEqual(ticket.labels.filter((label) => label.startsWith("try:") || label.startsWith("parked")), [], lines.join("\n"));
  assert.deepEqual(ticket.comments.filter((body) => /sent back|parked/i.test(body)), []);
  assert.equal(existsSync(join(root, "wt", "1-github.broken")), false);
  assert.deepEqual(readdirSync(join(root, "state", "runs")), ["cook-1"]);
  stalled = false;
  await until(() => fake.prs.length > 0, kitchen.turn);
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
  // It commits a first part, stages a second one, and leaves a stash that a name conflict keeps from being set aside.
  writeFileSync(agent, AGENT.replace("git add feature.txt;", `git add feature.txt; moved=yes;`).replace("echo '{", `if [ "$moved" = yes ]; then echo more > more.txt; git add more.txt; git update-ref refs/brigade HEAD; git stash create > "$(git rev-parse --git-dir)/MERGE_AUTOSTASH"; fi; echo '{`), { mode: 0o755 });
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await until(() => lines.some((line) => line.startsWith("#1 sent back") || line === "#1 delivered"), kitchen.turn);
  assert.ok(lines.some((line) => /^#1 sent back — .*could not be committed/.test(line)), lines.join("\n"));
  assert.equal(fake.prs.length, 0);
  assert.equal(readFileSync(join(root, "wt", "1-github", "more.txt"), "utf8").trim(), "more");
  assert.ok(fake.issues.get(issue)?.labels.includes("try:1"));
});

test("a clone that keeps its references in reftable is not served: no agent starts and no worktree moves (#5078)", async (t) => {
  const { root, clone, agent } = origin();
  const reftable = join(root, "reftable");
  try { execFileSync("git", ["clone", "-q", "--ref-format=reftable", join(root, "origin.git"), reftable], { stdio: "pipe" }); } catch { return t.skip("this git has no reftable"); }
  sh(reftable, "worktree", "add", "-q", "-b", "cook/1-github", join(root, "wt", "1-github"), "HEAD");
  const fake = fakeGh();
  fake.add("Add a feature", ["fire"]);
  let launched = 0;
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone: reftable, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli({ ...ENV_GIT }, reftable),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => { launched += 1; return { command: agent, args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }; },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await assert.rejects(kitchen.turn(), /reftable.*not served/);
  assert.equal(launched, 0);
  assert.deepEqual(readdirSync(join(root, "wt")), ["1-github"]);
  assert.ok(existsSync(join(clone, ".git")));
});

test("a ready ticket is taken, cooked, delivered as a pull request, reviewed and merged", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });

  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.equal(sh(clone, "fetch", "-q", "origin") === "" && sh(clone, "ls-tree", "--name-only", "origin/cook/1-github").includes("feature.txt"), true);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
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
      if (kind === "pass" && [first, second].some((n) => basename(cwd) === `${n}-github`)) throw new Error("not a git repository");
      return { command: agent, args: [], input, cwd, env, secrets: {} };
    },
    places: () => 3, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock, log: (line) => lines.push(line),
  });
  const failures = (n: number) => lines.filter((line) => line.startsWith(`review #${n} failed`)).length;
  await until(() => fake.issues.get(third)?.closed === true && failures(first) > 0 && failures(second) > 0, kitchen.turn);
  assert.equal(fake.issues.get(third)?.closed, true, lines.join("\n"));
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual([failures(first), failures(second)], [1, 1], "held for 5 minutes");
  clock += 5 * 60_000;
  await kitchen.turn();
  assert.deepEqual([failures(first), failures(second)], [2, 2], "tried again");
  for (const n of [first, second]) assert.deepEqual(fake.issues.get(n)?.labels.filter((label) => /^try:|parked/.test(label)), [], "no try lost");
});

test("the kitchen tells the launcher each agent with a worktree has ended, once it has read its result (#4998, 3)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const ended: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    ended: (cwd) => ended.push(cwd),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.ok(ended.length >= 2, "the cook and the pass");
  assert.deepEqual([...new Set(ended)], [join(root, "wt", "1-github")]);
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

test("a ticket the manager gives no usable gesture is parked for the chef, not handed back to it every turn", async () => {
  const root = mkdtempSync(join(tmpdir(), "kitchen-"));
  const agent = join(root, "agent.sh");
  writeFileSync(agent, AGENT, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Something vague", []);
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone: root,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(process.env, root),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: process.env, secrets: {} }),
    places: () => 2,
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  await until(() => fake.issues.get(issue)?.labels.includes("parked:chef") === true, kitchen.turn);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["manager called on #1", "#1 parked for the chef — the manager gave no usable gesture"]);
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
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone: root, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(process.env, root), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: process.env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => fake.issues.get(issue)?.labels.includes("parked:chef") === true || lines.filter((line) => line.startsWith("manager called")).length > 1, kitchen.turn, 20);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["manager called on #1", "#1 parked for the chef — the manager gave no usable gesture"]);
});

// The fingerprint of a branch's own diff on `files`, computed apart from the kitchen: `git patch-id --verbatim`.
const changeOn = (clone: string, branch: string, files: string[]) => {
  sh(clone, "fetch", "-q", "origin");
  const diff = execFileSync("git", ["-C", clone, "diff", "--binary", "--no-renames", "origin/main", `origin/${branch}`, "--", ...files]);
  return execFileSync("git", ["-C", clone, "patch-id", "--verbatim"], { input: diff }).toString().split(" ")[0];
};
const requests = (ticket: FakeIssue) => ticket.comments.filter((body) => body.startsWith("The pass approves PR #"));

// Flipped by a test: kitchen.json cannot be read (settings() is null).
const gate = { unreadable: false };
async function riskKitchen(body = "", stopAt?: (args: string[]) => boolean) {
  gate.unreadable = false;
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const issue = fake.add("Touch the kitchen", ["fire"], body);
  if (body !== "") {
    sh(seed, "push", "-q", "origin", "HEAD:refs/heads/epic/7");
    fake.options.epicBranches.push(7);
  }
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  // A restarted kitchen is a new one on the same state.
  const open = () => openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    settings: () => (gate.unreadable ? null : { risk: ["feature"], release: "auto", design: "auto", screens: [] }),
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  let kitchen = open();
  if (body !== "") return { fake, ticket: fake.issues.get(issue) as FakeIssue, kitchen, lines, seed, clone };
  if (stopAt !== undefined) {
    fake.stopAt(stopAt);
    await Promise.race([until(() => false, kitchen.turn), fake.stopped]);
    kitchen = open();
  }
  await until(() => fake.issues.get(issue)?.labels.includes("parked:chef") === true, kitchen.turn);
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.match(ticket.comments.at(-1) ?? "", /^The pass approves PR #100, but it touches a risk zone/);
  // Its last line names the PR and the fingerprint of the change the chef is shown: the PR's own diff on its risk files (#4878).
  assert.ok(ticket.comments.at(-1)?.endsWith(`\n\n<!-- brigade:merge-request pr=100 change=${changeOn(clone, "cook/1-github", ["feature.txt"])} -->`), ticket.comments.at(-1) ?? "");
  assert.ok(ticket.labels.includes("approved"));
  // The chef answers merge on the TODO card: the app posts the answer and lifts parked:chef (app/src/board-actions/answer-github.ts).
  ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  lines.length = 0;
  return { fake, ticket, kitchen, lines, seed, clone };
}

test("a chef's merge answer on a PR parked for a risk zone merges it, with no cook and no new pass", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen();
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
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
  await until(() => ticket.closed, kitchen.turn);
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
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
  assert.deepEqual(lines, ["#1 is not the change the chef approved: the pass judges it again", "#1 in review (PR #100)"]);
  assert.equal(requests(ticket).length, 2);
  assert.ok(requests(ticket)[1]?.endsWith(`change=${changeOn(clone, "cook/1-github", ["feature-two.txt", "feature.txt"])} -->`), requests(ticket)[1] ?? "");
  // The chef approves this change: it is merged.
  ticket.comments.push("Merge.");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("a red CI after the chef's merge answer, with no design review, sends the ticket to a cook as main does: no try, no pass; green again with the change the chef approved, it merges (#5105, 2)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen();
  ticket.labels.push("try:2");
  (fake.prs[0] as FakePr).checks = "FAILURE";
  await until(() => lines.includes("#1 taken"), kitchen.turn);
  assert.deepEqual(lines, ["#1 taken"]);
  assert.equal(fake.prs[0]?.merged, false);
  assert.deepEqual(ticket.labels.filter((label) => /^try:|^approved$|^in-pass$|^parked/.test(label)), ["try:2"]);
  assert.equal(ticket.comments.some((body) => /^(?:Sent back to a cook|Parked for the supervisor)/.test(body)), false, ticket.comments.join("\n---\n"));
  // The cook's version is green and is the change the chef approved: the pass approves it, and it merges with no new request.
  (fake.prs[0] as FakePr).checks = "SUCCESS";
  await until(() => ticket.closed, kitchen.turn);
  assert.deepEqual(lines, ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
  assert.deepEqual([requests(ticket).length, ticket.comments.some((body) => /^Sent back to a cook/.test(body))], [1, false]);
});

test("a pull request parked for the chef's merge that starts conflicting goes back to a cook, then waits for the chef again once approved (#4492)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Touch a risk zone", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    settings: () => ({ risk: ["feature.txt"], release: "auto", design: "auto", screens: [] }),
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });
  const labels = () => fake.issues.get(issue)?.labels ?? [];

  await until(() => labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved"), ["parked:chef", "approved"], lines.join("\n"));
  await kitchen.turn();
  assert.ok(labels().includes("parked:chef"), "a mergeable pull request keeps waiting for the chef");

  (fake.prs[0] as FakePr).conflicting = true;
  await until(() => !labels().includes("parked:chef"), kitchen.turn);
  assert.deepEqual(labels().filter((l) => l === "parked:chef" || l === "approved" || /^try:/.test(l)), []);
  assert.ok(fake.issues.get(issue)?.comments.includes("Sent back to a cook: its branch conflicts with the base branch"));

  (fake.prs[0] as FakePr).conflicting = false;
  await until(() => labels().includes("parked:chef"), kitchen.turn);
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
  const kitchen = openKitchen({
    repo: "o/r",
    base: "main",
    clone,
    worktrees: join(root, "wt"),
    state: join(root, "state"),
    gh: fake.gh,
    git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2,
    secrets: { GH_TOKEN: "ghp_secretvalue1234" },
    supervisorEveryMs: Number.MAX_SAFE_INTEGER,
    log: (line) => lines.push(line),
  });

  await until(() => fake.prs.length > 0, kitchen.turn);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\nCriterion 1: served, delivery 2\nToken [secret:GH_TOKEN] not shown\n`, lines.join("\n"));
  await until(() => (fake.issues.get(issue)?.comments.length ?? 0) > 0, kitchen.turn);
  assert.match(readFileSync(passInput, "utf8"), /# La description de la PR #100 \(le compte rendu du cook\)\n\nCloses #1\n\nCriterion 1: served, delivery 2\n/);

  await until(() => fake.prs[0]?.body?.includes("delivery 3") === true, kitchen.turn);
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
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, secrets: {}, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await until(() => lines.includes(`#${issue} delivered`), kitchen.turn);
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
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, secrets: {}, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  const report = (n: number) => `Criterion 1: served, complete report of delivery ${n}\nCriterion 2: capture kept from the delivery before`;
  const first = readFileSync(new URL("../../../agents/kitchen/cook.md", import.meta.url), "utf8").slice(0, 60);
  const again = readFileSync(new URL("../../../agents/kitchen/cook-again.md", import.meta.url), "utf8").replace("{{pr}}", "100");
  for (const n of [1, 2, 3]) {
    await until(() => fake.prs[0]?.body === `Closes #${issue}\n\n${report(n)}\n`, kitchen.turn, 20);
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
  await until(() => existsSync(ended), kitchen.turn);
  // The file is touched before the process exits (on Windows the kitchen can still see it running): wait until the kitchen has judged that pass, still under a running workflow.
  await until(() => !existsSync(join(root, "state", "runs", `pass-${issue}`)), kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, false, lines.join("\n"));
  assert.equal(passes, 1);
  assert.ok(fake.issues.get(issue)?.labels.includes("in-pass"));
  for (const pr of fake.prs) pr.running = false;
  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.issues.get(issue)?.closed, true, lines.join("\n"));
  assert.equal(passes, 2);
});

test("a child is cooked from its epic's branch, its PR goes into it, and once merged it is closed (#4699)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen("Epic: #7");
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.base, "epic/7", lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, true);
  assert.equal(ticket.comments.at(-1), "Merged into epic/7: ships with #7.");
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"]);
});

test("a child PR touching a risk path is merged without the chef: its risk zones are judged at the epic's PR (#4699)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen("Epic: #7");
  await until(() => ticket.closed, kitchen.turn);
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
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 0, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await kitchen.turn();
  await kitchen.turn();
  const children = [...fake.issues.values()].filter((one) => one.number !== epic);
  assert.equal(children.length, 1, lines.join("\n"));
  assert.match(children[0]?.body ?? "", new RegExp(`^Epic: #${epic}\\n\\n.*conflicts with main`));
});

// An epic whose branch is pushed and whose PR into main is open: the pass answers `answer`, the project releases as `release`.
function epicKitchen(release: "auto" | "chef", riskPaths: string[], answer: string, design: "auto" | "chef" = "auto", withCaptures = false) {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "in-pass", "prio:1"]);
  (fake.issues.get(epic) as FakeIssue).comments.push("Split by the manager into #8.");
  // The epic's branch holds its own work: the kitchen reads the files in risk zones from the PR's own diff (#4878).
  writeFileSync(join(seed, "feature.txt"), "epic work");
  sh(seed, "add", "feature.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "epic work");
  if (withCaptures) {
    const folder = join(seed, "docs/captures", String(epic));
    mkdirSync(folder, { recursive: true });
    for (const name of ["before.png", "after.png"]) writeFileSync(join(folder, name), Buffer.from("\x89PNG\r\n\x1a\nimage", "latin1"));
    writeFileSync(join(folder, "review.json"), JSON.stringify({ source: sh(seed, "rev-parse", "HEAD").trim(), screens: [{ name: "Feature", note: "Changed.", before: "before.png", after: "after.png" }] }));
    sh(seed, "add", "-A");
    sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "captures");
  }
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  fake.prs.push({ number: 50, head: `epic/${epic}`, checks: "SUCCESS", merged: false, base: "main", body: "Epic PR.\n" });
  const pass = join(root, "pass.sh");
  writeFileSync(pass, `#!/bin/sh\ncat >/dev/null\ncat <<'EOF_ANSWER'\n${JSON.stringify({ type: "result", result: answer })}\nEOF_ANSWER\n`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => ({ command: kind === "pass" ? pass : agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => ({ risk: riskPaths, release, design, screens: design === "chef" ? ["feature"] : [] }), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  return { fake, epic, ticket: fake.issues.get(epic) as FakeIssue, kitchen: restart(), restart, lines };
}
const SOUND = "All of Done when is there.\n## What changes for the user\nYou can now do the big thing.\nVERDICT: merge";

test("an approved epic PR with release auto and no risk path is merged and the epic closes (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("auto", [], SOUND);
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(ticket.closed, true);
  assert.equal(ticket.labels.includes("parked:chef"), false);
  assert.match(fake.prs[0]?.body ?? "", /## What changes for the user\nYou can now do the big thing\./);
});

test("with release chef an approved epic PR waits with parked:chef + approved and is merged on the chef's merge (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("chef", [], SOUND);
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.ok(ticket.labels.includes("approved"), lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
  ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.deepEqual(ticket.labels.filter((label) => label === "parked:chef" || label === "approved"), []);
});

test("a risk path in the epic's diff makes it wait for the chef even with release auto (#4702)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("auto", ["feature"], SOUND);
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.ok(ticket.labels.includes("approved"), lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
  assert.equal(ticket.closed, false);
  assert.match(ticket.comments.at(-1) ?? "", /touches a risk zone/);
});

test("a refused epic PR opens one child carrying the reason, the epic stays in-pass, and the user changes join the PR's body (#4702)", async () => {
  const { fake, epic, ticket, kitchen, lines } = epicKitchen("auto", [], "Not there yet.\n## What changes for the user\nHalf of it.\nVERDICT: refuse — the export is missing");
  await until(() => fake.issues.size > 1, kitchen.turn);
  await kitchen.turn();
  const children = [...fake.issues.values()].filter((one) => one.number !== epic);
  assert.equal(children.length, 1, lines.join("\n"));
  assert.match(children[0]?.body ?? "", new RegExp(`^Epic: #${epic}\\n\\n.*the export is missing`));
  assert.ok(ticket.labels.includes("in-pass"));
  assert.equal(ticket.closed, false);
  assert.equal(fake.prs[0]?.merged, false);
  assert.match(fake.prs[0]?.body ?? "", /## What changes for the user\nHalf of it\./);
  // The epic records the refusal: it cancels the chef's earlier approvals (#4878).
  assert.ok(ticket.comments.includes(`The kitchen: refused by the pass: the export is missing. Child #${children[0]?.number} is opened for it.`), ticket.comments.join("\n"));
});

test("on an epic, a chef's answer that asks for a change opens exactly one child with the chef's exact words, even after a restart (#4878, 3)", async () => {
  const { fake, epic, ticket, kitchen, restart, lines } = epicKitchen("chef", [], SOUND);
  await until(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  const words = "Rename the export button to \"Download\", then it can go.\n\nAnd keep the old column order.";
  ticket.comments.push(`<!-- brigade:reponse gesture=resume -->\n${words}`);
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
  // The kitchen stops once the child is open, before the epic's labels; the next one takes over.
  fake.stopAt((args) => args[1] === "edit" && args[2] === String(epic) && args.includes("in-pass"));
  await Promise.race([until(() => false, kitchen.turn), fake.stopped]);
  const again = restart();
  for (let i = 0; i < 3; i++) await again.turn();
  const children = [...fake.issues.values()].filter((one) => one.body.startsWith(`Epic: #${epic}\n`));
  assert.deepEqual(children.map((one) => [one.title, one.body]), [[`Epic #${epic}: the chef's answer on PR #50`, `Epic: #${epic}\n\nThe chef answered the merge request of PR #50:\n\n${words}`]], lines.join("\n"));
  assert.ok(ticket.labels.includes("in-pass"), ticket.labels.join(","));
  assert.ok(!ticket.labels.includes("approved"));
  assert.equal(fake.prs[0]?.merged, false);
});

test("with kitchen.json unreadable no pass starts and nothing merges, while a cook still starts; the pass runs once it can be read (#4905)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let readable = false;
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => (readable ? { risk: [], release: "auto", design: "auto", screens: [] } : null), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => lines.includes("#1 delivered"), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered"]);
  assert.equal(fake.prs[0]?.merged, false);
  readable = true;
  await until(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("a pass that ran when kitchen.json became unreadable does not merge: its ticket stays in-pass and is judged again (#4905)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let readable = true;
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => (readable ? { risk: [], release: "auto", design: "auto", screens: [] } : null), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => lines.includes("#1 in review (PR #100)"), kitchen.turn);
  readable = false;
  await until(() => lines.some((line) => line.includes("not merged")), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.equal(fake.prs[0]?.merged, false);
  assert.ok(ticket.labels.includes("in-pass"), ticket.labels.join(","));
  assert.equal(lines.filter((line) => line.endsWith("in review (PR #100)")).length, 1);
  readable = true;
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
  assert.equal(lines.filter((line) => line.endsWith("in review (PR #100)")).length, 2);
});

test("an approved ticket stays as it is while kitchen.json is unreadable, and is merged once it can be read (#4905)", async () => {
  const { fake, ticket, kitchen, lines } = await riskKitchen();
  gate.unreadable = true;
  for (let i = 0; i < 4; i++) await kitchen.turn();
  assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
  assert.deepEqual(lines, []);
  assert.ok(ticket.labels.includes("approved"));
  gate.unreadable = false;
  await until(() => ticket.closed, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

// An epic whose branch holds its own work and has one child open (so its PR is not opened): `result` plays the CI of a head commit (#4923).
function redEpic() {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "prio:2"]);
  fake.add("Some work", ["fire"], `Epic: #${epic}`);
  sh(seed, "checkout", "-q", "-b", `epic/${epic}`);
  writeFileSync(join(seed, "feature.txt"), "epic work");
  sh(seed, "add", "feature.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "epic work");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  const result = (branch: string, conclusion: string) => fake.options.results.set(branch, { sha: sh(join(root, "origin.git"), "rev-parse", `refs/heads/${branch}`).trim(), conclusion });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 0, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const repairs = () => [...fake.issues.values()].filter((one) => one.title.includes("repair the red branch"));
  return { fake, epic, seed, root, result, kitchen: restart(), restart, lines, repairs, main: () => sh(join(root, "origin.git"), "rev-parse", "refs/heads/main").trim() };
}

test("a red epic branch on a green main opens one repair ticket at prio:0, a child of the epic, naming the failing tests (#4923, 1)", async () => {
  const { fake, epic, result, kitchen, repairs, lines } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 1, lines.join("\n"));
  const [ticket] = repairs() as [FakeIssue];
  assert.equal(ticket.title, `Epic #${epic}: repair the red branch epic/${epic}`);
  assert.deepEqual(ticket.labels, ["fire", "prio:0"]);
  assert.match(ticket.body, new RegExp(`^Epic: #${epic}\\n`));
  assert.match(ticket.body, /not ok 1 - the epic's own test/);
  assert.ok(!ticket.body.includes("ok 2 - fine"));
  // The duration guard's failure comes with its lines: the slow test and the limit (#5088).
  assert.match(ticket.body, /✖ garde de durée \(#2129\)[^\n]*\n[^\n]*le test « slow » dure 3010 ms, la limite est 2000 ms/);
  assert.ok(fake.issues.get(epic)?.comments.some((one) => one.includes(`Child #${ticket.number} is opened`)));
});

test("a second red result opens no second ticket while the first is open; a new red one opens another once it is closed (#4923, 2)", async () => {
  const { epic, result, kitchen, repairs, fake } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(repairs().length, 1);
  (repairs()[0] as FakeIssue).closed = true;
  await kitchen.turn();
  assert.equal(repairs().length, 2, "the first one is closed: the branch is still red");
  assert.equal(fake.issues.size, 4);
});

test("a restarted kitchen opens no second repair ticket (#4923, 2)", async () => {
  const { epic, result, kitchen, restart, repairs } = redEpic();
  result("main", "success");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  await restart().turn();
  await restart().turn();
  assert.equal(repairs().length, 1);
});

test("a green or unfinished epic branch opens nothing; a red one waits while main is red (#4923, 1, 3)", async () => {
  const { epic, result, kitchen, repairs, fake } = redEpic();
  await kitchen.turn();
  result("epic/" + epic, "success");
  result("main", "success");
  await kitchen.turn();
  result("epic/" + epic, "failure");
  result("main", "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 0);
  assert.equal(fake.issues.size, 2, "main's own repair stays the supervisor's");
});

test("a fix merged on main reaches the red epic branch once main is green, and opens no repair ticket (#4923, 4)", async () => {
  const { fake, epic, seed, root, result, kitchen, repairs, main, lines } = redEpic();
  // The epic was cut from a red main; the fix lands on main afterwards.
  result("main", "failure");
  result("epic/" + epic, "failure");
  await kitchen.turn();
  assert.equal(repairs().length, 0);
  sh(seed, "checkout", "-q", "main");
  writeFileSync(join(seed, "fix.txt"), "the fix");
  sh(seed, "add", "fix.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "the fix");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  result("main", "success");
  await kitchen.turn();
  const bare = join(root, "origin.git");
  assert.equal(sh(bare, "merge-base", "--is-ancestor", main(), `refs/heads/epic/${epic}`), "", lines.join("\n"));
  assert.equal(repairs().length, 0);
  assert.ok(sh(bare, "ls-tree", "--name-only", `refs/heads/epic/${epic}`).includes("fix.txt"));
  await kitchen.turn();
  assert.equal(repairs().length, 0, "the new head has no result yet");
  assert.equal(fake.issues.size, 2);
});

// A manager that splits one ticket in two (#4967); any other agent is the fake one.
function splitter(root: string, agent: string, ticket: number, before: object[] = []) {
  const answer = `Two parts.\n\n\`\`\`json\n${JSON.stringify({ actions: [...before, { split: ticket, tickets: [{ title: "Part one", body: "First half." }, { title: "Part two", body: "Second half." }] }] })}\n\`\`\``;
  const script = join(root, "splitter.sh");
  writeFileSync(script, `#!/bin/sh\ninput=$(cat)\ncase "$input" in\n  *"Tu es le **manager**"*) cat <<'EOF_ANSWER'\n${JSON.stringify({ type: "result", result: answer })}\nEOF_ANSWER\n  ;;\n  *) printf '%s' "$input" | "${agent}" ;;\nesac\n`, { mode: 0o755 });
  return script;
}

// Epic #1 (its branch pushed) has a child #2 the manager splits; #3 waits for #2 in its body, #4 by a GitHub link (#4967).
// `events` says, in order, which tickets were taken and closed.
function childSplit() {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const epic = fake.add("Big thing", ["epic", "prio:1"]);
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  const child = fake.add("Too big a child", ["prio:2"], `All of it.\n\nEpic: #${epic}`);
  (fake.issues.get(epic) as FakeIssue).comments.push(`The kitchen's manager: split into #${child}.`);
  const byBody = fake.add("Waits in its body", ["fire"], `Depends on #${child}`);
  const byLink = fake.add("Waits by a link", ["fire"]);
  (fake.issues.get(byLink) as FakeIssue).blockedBy = [child];
  const events: string[] = [];
  const gh: Gh = async (args, input) => {
    const out = await fake.gh(args, input);
    if (args[0] === "issue" && args[1] === "edit" && args.includes("--add-label") && args[args.indexOf("--add-label") + 1]?.split(",").includes("taken")) events.push(`taken #${args[2]}`);
    if (args[0] === "issue" && args[1] === "close") events.push(`closed #${args[2]}`);
    return out;
  };
  const manager = splitter(root, agent, child);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const replacements = () => [...fake.issues.values()].filter((one) => new RegExp(`^Split from #${child}\\.$`, "m").test(one.body));
  // Nothing that waited for the split ticket is taken before every replacement is closed.
  const startedEarly = () => [byBody, byLink].filter((n) => events.includes(`taken #${n}`) && replacements().some((r) => !events.slice(0, events.indexOf(`taken #${n}`)).includes(`closed #${r.number}`)));
  return { fake, root, epic, child, byBody, byLink, events, lines, kitchen: restart(), restart, replacements, startedEarly, bare: join(root, "origin.git") };
}

test("a split child's tickets are children of its epic, cooked and merged on epic/<epic>; it never becomes an epic and gets no branch (#4967, 1)", async () => {
  const { fake, epic, child, kitchen, replacements, startedEarly, lines, bare } = childSplit();
  await until(() => replacements().length === 2 && replacements().every((one) => one.closed), kitchen.turn, 20);
  const [one, two] = replacements() as [FakeIssue, FakeIssue];
  assert.deepEqual([one.title, two.title], ["Part one", "Part two"], lines.join("\n"));
  for (const ticket of [one, two]) {
    assert.match(ticket.body, new RegExp(`\\n\\nEpic: #${epic}\\nSplit from #${child}\\.$`));
    assert.deepEqual(ticket.labels.filter((label) => label !== "fire"), ["prio:2"]);
    assert.ok(ticket.closed, lines.join("\n"));
    assert.equal(ticket.comments.at(-1), `Merged into epic/${epic}: ships with #${epic}.`);
    const pr = fake.prs.find((p) => p.head === `cook/${ticket.number}-github`);
    assert.deepEqual([pr?.base, pr?.merged], [`epic/${epic}`, true]);
  }
  const split = fake.issues.get(child) as FakeIssue;
  assert.ok(!split.labels.includes("epic"));
  assert.deepEqual(fake.branches, []);
  assert.equal(sh(bare, "for-each-ref", "--format=%(refname)", "refs/heads/epic/").trim(), `refs/heads/epic/${epic}`);
  assert.deepEqual(startedEarly(), []);
});

test("a split child closes as not planned with a comment naming its replacements, and what waited for it waits for all of them, in its body and its links (#4967, 2, 3)", async () => {
  const { fake, child, byBody, byLink, kitchen, replacements, lines } = childSplit();
  await until(() => fake.issues.get(child)?.closed === true, kitchen.turn, 20);
  const [one, two] = replacements().map((r) => r.number) as [number, number];
  const split = fake.issues.get(child) as FakeIssue;
  assert.equal(split.reason, "not planned", lines.join("\n"));
  assert.deepEqual(split.comments, [`The kitchen's manager: split into #${one}, #${two}, children of #1: they replace this ticket, which closes.`, `The kitchen's manager: Closed: replaced by #${one}, #${two}.`]);
  assert.equal(fake.issues.get(byBody)?.body, `Depends on #${child}\n\nDepends on #${one}, #${two}: they replace #${child}.\n`);
  assert.deepEqual(fake.issues.get(byLink)?.blockedBy, [child, one, two]);
  assert.equal(fake.issues.get(byLink)?.body, "");
});

// The split's writes on GitHub, in order: two tickets opened, #3's body, #4's two links, the comment, the closing, its comment.
const SPLIT_WRITES = ["issue create", "issue create", "issue edit 3", "POST repos/o/r/issues/4/dependencies/blocked_by", "POST repos/o/r/issues/4/dependencies/blocked_by", "issue comment 2", "issue close 2", "issue comment 2"];
const writeOf = (args: string[]) => (args[0] === "issue" && ["create", "edit", "comment", "close"].includes(args[1] ?? "") ? args.slice(0, args[1] === "create" ? 2 : 3).join(" ") : args.includes("POST") ? `POST ${args[3]}` : null);
for (let stop = 1; stop <= SPLIT_WRITES.length; stop++) {
  test(`a kitchen stopped before the split's write ${stop} of ${SPLIT_WRITES.length} (${SPLIT_WRITES[stop - 1]}) finishes it once restarted: no ticket twice, nothing started early (#4967, 2, 6)`, async () => {
    const { fake, child, byBody, byLink, kitchen, restart, replacements, startedEarly, lines } = childSplit();
    const seen: string[] = [];
    fake.stopAt((args) => writeOf(args) !== null && seen.push(writeOf(args) as string) === stop);
    await Promise.race([until(() => false, kitchen.turn, 20), fake.stopped]);
    assert.deepEqual(seen, SPLIT_WRITES.slice(0, stop), lines.join("\n"));
    const again = restart();
    await until(() => fake.issues.get(child)?.closed === true, again.turn, 20);
    await again.turn();
    const [one, two] = replacements().map((r) => r.number) as [number, number];
    assert.deepEqual(replacements().map((r) => r.title), ["Part one", "Part two"], lines.join("\n"));
    const split = fake.issues.get(child) as FakeIssue;
    assert.deepEqual([split.closed, split.reason], [true, "not planned"]);
    assert.deepEqual(split.comments.filter((body) => body.includes("they replace this ticket")), [`The kitchen's manager: split into #${one}, #${two}, children of #1: they replace this ticket, which closes.`]);
    // The closing's own comment is the one write a stop just before it loses: the comment above already names the replacements.
    assert.equal(split.comments.filter((body) => body.includes("Closed: replaced by")).length, stop === SPLIT_WRITES.length ? 0 : 1);
    assert.equal(fake.issues.get(byBody)?.body.split(`Depends on #${one}, #${two}`).length, 2);
    assert.deepEqual(fake.issues.get(byLink)?.blockedBy, [child, one, two]);
    assert.deepEqual(fake.branches, []);
    assert.deepEqual(startedEarly(), []);
  });
}

test("a lone ticket, and an epic with no parent, split as before: a branch epic/<n> from main, children of the ticket, which becomes an epic and stays open (#4967, 4)", async () => {
  for (const labels of [[], ["epic"]]) {
    const { root, clone, agent } = origin();
    const fake = fakeGh();
    fake.options.origin = join(root, "origin.git");
    const ticket = fake.add("Big work", [...labels, "prio:3"], "All of it.");
    const manager = splitter(root, agent, ticket);
    const lines: string[] = [];
    // One place for the manager to be called; none once the split is done, so no child is cooked.
    const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(process.env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env: process.env, secrets: {} }), places: () => (fake.issues.size > 1 ? 0 : 1), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
    await until(() => fake.issues.size === 3, kitchen.turn, 20);
    const split = fake.issues.get(ticket) as FakeIssue;
    const children = [...fake.issues.values()].filter((one) => one.number !== ticket);
    assert.deepEqual(children.map((one) => [one.title, one.body, one.labels]), [["Part one", `First half.\n\nEpic: #${ticket}\nSplit from #${ticket}.`, ["fire", "prio:3"]], ["Part two", `Second half.\n\nEpic: #${ticket}\nSplit from #${ticket}.`, ["fire", "prio:3"]]], lines.join("\n"));
    assert.deepEqual(fake.branches, [`refs/heads/epic/${ticket}`]);
    assert.equal(sh(join(root, "origin.git"), "rev-parse", `refs/heads/epic/${ticket}`), sh(join(root, "origin.git"), "rev-parse", "refs/heads/main"));
    assert.deepEqual([split.closed, split.labels.includes("epic"), split.comments], [false, true, [`The kitchen's manager: split into #${children[0]?.number}, #${children[1]?.number}.`]]);
  }
});

// A lone ticket's split (#5136): a manager that splits it in two, a kitchen whose GitHub stops or fails around each write, and a restart.
function loneSplit(wrap: (gh: Gh) => Gh = (gh) => gh, before: object[] = [], extra = 0) {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const ticket = fake.add("Big work", ["prio:3"], "All of it.");
  const manager = splitter(root, agent, ticket, before);
  const lines: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: wrap(fake.gh), git: gitCli(process.env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: manager, args: [], input, cwd, env: process.env, secrets: {} }), places: () => (fake.issues.size > 1 + extra ? 0 : 1), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const children = () => [...fake.issues.values()].filter((one) => one.number !== ticket);
  const done = () => (fake.issues.get(ticket) as FakeIssue).comments.length > 0;
  return { fake, ticket, lines, kitchen: restart(), restart, children, done };
}
const LONE_WRITES = ["POST repos/o/r/git/refs", "issue create", "issue create", "issue edit 1", "issue comment 1"];
for (let stop = 1; stop <= LONE_WRITES.length; stop++) {
  test(`a kitchen stopped before a lone split's write ${stop} of ${LONE_WRITES.length} (${LONE_WRITES[stop - 1]}) finishes it once restarted, without asking the manager again and without a child twice (#5136, 1, 2, 3, 4)`, async () => {
    const { fake, ticket, kitchen, restart, children, done, lines } = loneSplit();
    const seen: string[] = [];
    fake.stopAt((args) => writeOf(args) !== null && seen.push(writeOf(args) as string) === stop);
    await Promise.race([until(() => false, kitchen.turn, 20), fake.stopped]);
    assert.deepEqual(seen, LONE_WRITES.slice(0, stop), lines.join("\n"));
    // Until every child exists, the parent has neither its label nor its comment.
    const parent = fake.issues.get(ticket) as FakeIssue;
    if (stop <= 3) assert.deepEqual([parent.labels.includes("epic"), parent.comments], [false, []]);
    const again = restart();
    await until(done, again.turn, 20);
    await again.turn();
    assert.deepEqual(children().map((one) => one.title), ["Part one", "Part two"], lines.join("\n"));
    assert.deepEqual([parent.labels.includes("epic"), parent.comments], [true, [`The kitchen's manager: split into #${children()[0]?.number}, #${children()[1]?.number}.`]]);
    assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
  });
}

test("a child created on GitHub whose creation answered with an error is found again, not created twice; the parent waits for all its children (#5136, 2, 3, 4)", async () => {
  let armed = true;
  const failing = (gh: Gh): Gh => async (args, input) => {
    const out = await gh(args, input);
    if (armed && args[0] === "issue" && args[1] === "create" && input?.includes("First half.")) { armed = false; throw new Error("gh: HTTP 502"); }
    return out;
  };
  const { fake, ticket, kitchen, children, done, lines } = loneSplit(failing);
  await kitchen.turn(); await kitchen.turn();
  await until(() => !armed, kitchen.turn, 20);
  assert.equal(children().length, 1);
  assert.deepEqual([(fake.issues.get(ticket) as FakeIssue).labels.includes("epic"), (fake.issues.get(ticket) as FakeIssue).comments], [false, []]);
  await until(done, kitchen.turn, 20);
  assert.deepEqual(children().map((one) => one.title), ["Part one", "Part two"], lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
});

test("a split that keeps failing replays only itself, then parks its ticket and forgets the run; the gestures before it are done once (#5136, 1, 3)", async () => {
  const failing = (gh: Gh): Gh => async (args, input) => {
    if (args[0] === "issue" && args[1] === "create" && input?.includes("First half.")) throw new Error("gh: HTTP 502");
    return gh(args, input);
  };
  const before = [{ open: { title: "Side ticket", body: "Aside." } }, { comment: 1, body: "Noted." }];
  const { fake, ticket, kitchen, lines } = loneSplit(failing, before);
  await until(() => (fake.issues.get(ticket) as FakeIssue).labels.includes("parked"), kitchen.turn, 40);
  const side = [...fake.issues.values()].filter((one) => one.title === "Side ticket");
  assert.equal(side.length, 1, lines.join("\n"));
  const parent = fake.issues.get(ticket) as FakeIssue;
  assert.equal(parent.comments.filter((one) => one.includes("Noted.")).length, 1);
  assert.equal(parent.labels.includes("epic"), false);
  assert.equal(parent.labels.includes("parked"), true, lines.join("\n"));
  assert.equal(parent.comments.filter((one) => one.includes("split stopped")).length, 1);
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
  assert.equal(lines.filter((line) => line.includes("split stopped") || line.includes("could not be applied")).length >= 4, true);
});

test("a temporary error on a gesture before a split that stops is kept through the replay, retried later, and never parks its ticket for the chef (#5136, 1, 3)", async () => {
  let armed = true, stops = true;
  const failing = (gh: Gh): Gh => async (args, input) => {
    if (armed && args[0] === "issue" && args[1] === "comment" && args[2] === "2") { armed = false; throw new Error("gh: HTTP 502"); }
    if (stops && args[0] === "issue" && args[1] === "create" && input?.includes("First half.")) { stops = false; throw new Error("gh: HTTP 502"); }
    return gh(args, input);
  };
  const { fake, ticket, kitchen, children, done, lines } = loneSplit(failing, [{ comment: 2, body: "Noted." }], 1);
  const other = fake.add("Other work", ["prio:3"], "Elsewhere.");
  assert.equal(other, 2);
  await until(done, kitchen.turn, 40);
  assert.deepEqual(children().filter((one) => one.number !== other).map((one) => one.title), ["Part one", "Part two"], lines.join("\n"));
  assert.equal(lines.some((line) => line.includes("#2 GitHub answered with a temporary error, retried later")), true, lines.join("\n"));
  assert.equal((fake.issues.get(other) as FakeIssue).labels.includes("parked:chef"), false, lines.join("\n"));
  assert.equal(lines.filter((line) => line.startsWith("manager called")).length, 1);
  assert.equal((fake.issues.get(ticket) as FakeIssue).labels.includes("epic"), true);
});

test("a nested epic split before #4967 keeps its branch: its child is merged on it, and its own pull request goes to main as before (#4967, 5)", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  const bare = join(root, "origin.git");
  fake.options.origin = bare;
  const top = fake.add("Top epic", ["epic"]);
  const nested = fake.add("Nested epic", ["epic"], `Epic: #${top}`);
  (fake.issues.get(top) as FakeIssue).comments.push(`The kitchen's manager: split into #${nested}.`);
  (fake.issues.get(nested) as FakeIssue).comments.push("The kitchen's manager: split into #3.");
  const child = fake.add("Child of the nested epic", ["fire"], `Epic: #${nested}`);
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${top}`);
  writeFileSync(join(seed, "nested.txt"), "nested work");
  sh(seed, "add", "nested.txt");
  sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "nested work");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${nested}`);
  fake.options.epicBranches.push(top, nested);
  const heads = () => [top, nested].map((n) => sh(bare, "rev-parse", `refs/heads/epic/${n}`).trim());
  const [topHead] = heads();
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await until(() => fake.prs.some((pr) => pr.head === `epic/${nested}`), kitchen.turn, 20);
  assert.deepEqual(fake.prs.map((pr) => [pr.head, pr.base, pr.merged]), [[`cook/${child}-github`, `epic/${nested}`, true], [`epic/${nested}`, "main", false]], lines.join("\n"));
  assert.match(fake.prs[1]?.body ?? "", new RegExp(`## Children\n\n- #${child} — Child of the nested epic$`));
  assert.equal(heads()[0], topHead, "the parent epic's branch does not move");
  assert.ok(sh(bare, "ls-tree", "--name-only", `refs/heads/epic/${nested}`).includes("nested.txt"));
  assert.deepEqual([fake.issues.size, fake.branches, lines.some((line) => line.startsWith("manager called"))], [3, [], false]);
});

test("the kitchen stays under 1,000 lines", () => {
  const dir = join(import.meta.dirname, "../../src/kitchen");
  const lines = readdirSync(dir).reduce((sum, file) => sum + readFileSync(join(dir, file), "utf8").split("\n").length - 1, 0);
  assert.ok(lines < 1000, `${lines} lines`);
});

test("the worktree of a ticket closed without a merge is removed, the one of an open ticket stays (#4658)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const closed = fake.add("Closed by hand", []);
  const open = fake.add("Still open", ["parked"]);
  (fake.issues.get(closed) as FakeIssue).closed = true;
  const worktrees = join(root, "wt");
  for (const n of [closed, open]) sh(clone, "worktree", "add", "-q", "-b", `cook/${n}-github`, join(worktrees, `${n}-github`), "origin/main");
  const env = { ...process.env };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees, state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 0, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await kitchen.turn();
  assert.equal(existsSync(join(worktrees, `${closed}-github`)), false, lines.join("\n"));
  assert.equal(existsSync(join(worktrees, `${open}-github`)), true);
  assert.equal(sh(clone, "worktree", "list", "--porcelain").includes(`${closed}-github`), false);
});

// A cook that proves its ticket is already done commits nothing and ends on `DONE:`; the pass answers `verdict`.
async function alreadyDone(verdict: string, tries: string[] = []) {
  const { root, clone } = origin();
  const agent = join(root, "done.sh");
  writeFileSync(agent, `#!/bin/sh\ninput=$(cat)\ncase "$input" in\n  *"Tu es un **cook**"*) printf '%s\\n' '{"type":"result","result":"Nothing to change.\\nDONE: the run 42 on main is green"}' ;;\n  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"${verdict}"}' ;;\nesac\n`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Make main green", ["fire", ...tries]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  const ticket = fake.issues.get(issue) as FakeIssue;
  return { fake, ticket, kitchen, until: (condition: () => boolean) => until(condition, kitchen.turn) };
}

test("a cook that proves its ticket is already done: the accepted proof closes it with no try counted, and no PR is opened (#4822)", async () => {
  const { fake, ticket, until: wait } = await alreadyDone("The proof holds.\\nVERDICT: merge");
  await wait(() => ticket.closed);
  assert.equal(ticket.closed, true, ticket.comments.join("\n"));
  assert.equal(fake.prs.length, 0);
  assert.ok(!ticket.labels.some((label) => label.startsWith("try:")), ticket.labels.join(","));
  assert.match(ticket.comments.join("\n"), /DONE: the run 42 on main is green/);
});

test("a refused proof counts a try and sends the ticket back to a cook (#4822)", async () => {
  const { ticket, until: wait } = await alreadyDone("Run 42 is not on main.\\nVERDICT: refuse — run 42 is not a run of main, so nothing proves it is green");
  await wait(() => ticket.labels.includes("try:1"));
  assert.equal(ticket.closed, false);
  assert.ok(ticket.labels.includes("try:1"), ticket.labels.join(","));
  assert.match(ticket.comments.join("\n"), /the proof that it is already done was refused: run 42 is not a run of main/);
  assert.match(ticket.comments.join("\n"), /^Sent back to a cook \(try 1\/3\): refused by the pass: /m);
});

// A project with no CI: its deliveries wait, and the project is told once (#4821). The ten minutes a CI has to start
// run from when the kitchen first saw a PR's head, never from when the PR opened (#4981): `clock` is the kitchen's time.
const noCiKitchen = (fake: ReturnType<typeof fakeGh>, root: string, clone: string, agent: string, clock = { t: Date.parse("2026-11-30T10:00:00Z") }, lines: string[] = []) => {
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  return openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }), places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock.t, log: (line) => lines.push(line) });
};
const noCiIssues = (fake: ReturnType<typeof fakeGh>) => [...fake.issues.values()].filter((i) => i.title.startsWith("Pull requests have no CI"));
const NO_CI_TITLE = "Pull requests have no CI: their deliveries wait";

test("two PRs with no check wait over several turns and a restart: no review, no merge, no try, a single issue in the project; a green check lets the pass judge", async () => {
  const { root, clone, agent, seed } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:00:00Z") };
  const first = fake.add("One", ["fire", "in-pass"]);
  fake.add("Two", ["fire", "in-pass"]);
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github", "HEAD:refs/heads/cook/2-github");
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, noCi: true }, { number: 101, head: "cook/2-github", checks: "SUCCESS", merged: false, noCi: true });
  let kitchen = noCiKitchen(fake, root, clone, agent, clock);
  await kitchen.turn();
  clock.t += 11 * MINUTE;
  for (let i = 0; i < 2; i++) await kitchen.turn();
  kitchen = noCiKitchen(fake, root, clone, agent, clock);
  for (let i = 0; i < 2; i++) await kitchen.turn();
  clock.t += 2 * 24 * 60 * MINUTE;
  kitchen = noCiKitchen(fake, root, clone, agent, clock);
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 1);
  assert.deepEqual(noCiIssues(fake)[0]?.labels, ["parked:chef"]);
  assert.equal(fake.prs.some((p) => p.merged), false);
  assert.deepEqual(fake.issues.get(first)?.labels, ["fire", "in-pass"]);
  assert.equal(fake.issues.get(first)?.closed, false);
  fake.prs[0]!.noCi = false;
  await until(() => fake.prs[0]?.merged === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true);
  assert.equal(fake.prs[1]?.merged, false);
});

test("an old PR whose new head has no check yet opens no issue for ten minutes from when its head was first seen, even after a restart (#4981)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:00:00Z") };
  fake.add("One", ["fire", "in-pass"]);
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, noCi: true });
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  clock.t += 9 * MINUTE;
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  // Its cook delivers again: a new head, ten new minutes.
  fake.prs[0]!.sha = "second";
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  clock.t += 9 * MINUTE;
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  assert.equal(noCiIssues(fake).length, 0);
  // Ten minutes after the kitchen first saw the head, kept across the restarts: the project has no CI.
  clock.t += 2 * MINUTE;
  await noCiKitchen(fake, root, clone, agent, clock).turn();
  assert.equal(noCiIssues(fake).length, 1);
});

test("a conflicting PR with no check is never read as a project with no CI; once it stops conflicting it gets its ten minutes again (#4981)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:00:00Z") };
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, noCi: true, conflicting: true });
  const kitchen = noCiKitchen(fake, root, clone, agent, clock);
  for (let i = 0; i < 3; i++, clock.t += 30 * MINUTE) await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 0);
  fake.prs[0]!.conflicting = false;
  await kitchen.turn();
  clock.t += 9 * MINUTE;
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 0);
  clock.t += 2 * MINUTE;
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 1);
});

// 30 November 2026, 10:54:37 UTC: #4907 is delivered again on PR 4956, opened 22 minutes before, whose new head has no
// check yet; the five other open PRs have theirs. The kitchen opened #4980, "Pull requests have no CI", for the chef.
test("the kitchen replays #4980: an older PR delivered again asks the chef nothing while its project's PRs have checks, and the wrong alert closes itself (#4981)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:54:27Z") };
  const lines: string[] = [];
  for (const n of [4951, 4952, 4953, 4954, 4955, 4956]) fake.prs.push({ number: n, head: `cook/${n - 49}-github`, checks: "SUCCESS", merged: false, running: n !== 4956 });
  const kitchen = noCiKitchen(fake, root, clone, agent, clock, lines);
  await kitchen.turn();
  clock.t += 10_000;
  Object.assign(fake.prs[5]!, { sha: "redelivered", noCi: true });
  await kitchen.turn();
  clock.t += 11 * MINUTE;
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 0);
  assert.deepEqual(lines.filter((line) => line.startsWith("PR #")), ["PR #4956 has no check ten minutes after its head was pushed, but PR #4951 had one: the project has a CI, the chef is not asked"]);
  // Once every other PR is merged, the memory of a recent check still holds, also after a restart.
  for (const pr of fake.prs.slice(0, 5)) pr.merged = true;
  for (let i = 0; i < 2; i++) await noCiKitchen(fake, root, clone, agent, clock, lines).turn();
  assert.equal(noCiIssues(fake).length, 0);
  // #4980 as the kitchen opened it, beside two it must leave alone: one the kitchen did not open, one someone answered.
  const alert = fake.add(NO_CI_TITLE, ["parked:chef"]);
  fake.issues.get(alert)!.author = "kitchen";
  const theirs = fake.add(NO_CI_TITLE, ["parked:chef"]);
  const answered = fake.add(NO_CI_TITLE, ["parked:chef"]);
  Object.assign(fake.issues.get(answered)!, { author: "kitchen", comments: ["We are adding one."] });
  await kitchen.turn();
  assert.equal(fake.issues.get(alert)?.closed, false, "no PR has a check: the alert is still true");
  fake.prs[5]!.noCi = false;
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(fake.issues.get(alert)?.closed, true);
  assert.deepEqual(fake.issues.get(alert)?.comments, ["Closed by the kitchen: PR #4956 has a check, so this project has a CI and this alert no longer holds."]);
  assert.ok(lines.includes(`#${alert} closed: PR #4956 has a check, this project has a CI`), lines.join("\n"));
  assert.equal(fake.issues.get(theirs)?.closed, false);
  assert.equal(fake.issues.get(answered)?.closed, false);
  assert.deepEqual(fake.issues.get(answered)?.comments, ["We are adding one."]);
});

// A delivery the kitchen cannot publish (#4880): the cook commits once and never again, the pass refuses.
const ONCE_AGENT = `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) git log --format=%s | grep -q "work" || { echo work > feature.txt; echo key > secret.txt; git add feature.txt secret.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; }; echo '{"type":"result","result":"Criterion 1: served, with a report long enough to be one"}' ;;
  *"Tu es le **pass**"*) echo '{"type":"result","result":"VERDICT: refuse — the pass refuses this delivery, for the test"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`;
function keptKitchen() {
  const { root, clone } = origin();
  const agent = join(root, "once.sh");
  writeFileSync(agent, ONCE_AGENT, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const launched: Kind[] = [];
  let pushes = 0;
  const git = gitCli(env, clone);
  // A restarted kitchen is a new one on the same state.
  const restart = () => openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh,
    git: (cwd, args, input) => ((pushes += args[0] === "push" ? 1 : 0), git(cwd, args, input)),
    launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), { command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  return { root, clone, fake, ticket: fake.issues.get(issue) as FakeIssue, lines, restart, cooks: () => launched.filter((kind) => kind === "cook").length, pushes: () => pushes };
}

test("a delivery whose push fails is kept with its report, then pushed by the kitchen after a restart, with no other cook (#4880, 1)", async () => {
  const k = keptKitchen();
  sh(k.clone, "remote", "set-url", "--push", "origin", join(k.root, "unreachable.git"));
  const kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  assert.match(k.lines.join("\n"), /#1 not published \(attempt 1\/3\), retried without a cook — git push: /);
  assert.ok(k.ticket.labels.includes("taken"), k.ticket.labels.join(","));
  sh(k.clone, "config", "--unset", "remote.origin.pushurl");
  await k.restart().turn();
  assert.equal(k.fake.prs.length, 1, k.lines.join("\n"));
  assert.equal(k.fake.prs[0]?.body, "Closes #1\n\nCriterion 1: served, with a report long enough to be one\n");
  assert.ok(k.ticket.labels.includes("in-pass") && !k.ticket.labels.includes("taken"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
  assert.ok(!k.ticket.comments.some((comment) => comment.startsWith("Sent back")), k.ticket.comments.join("\n"));
});

test("a push that worked and a pull request that failed: the retry only opens the pull request (#4880, 2)", async () => {
  const k = keptKitchen();
  k.fake.options.failCreates = 1;
  const kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  assert.equal(k.fake.prs.length, 0);
  assert.equal(k.pushes(), 1);
  await kitchen.turn();
  assert.equal(k.fake.prs.length, 1, k.lines.join("\n"));
  assert.equal(k.pushes(), 1, "the branch is not pushed again");
  assert.ok(sh(k.clone, "ls-remote", "origin", "refs/heads/cook/1-github").startsWith(sh(k.clone, "rev-parse", "cook/1-github").trim()));
  assert.ok(k.ticket.labels.includes("in-pass"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
});

test("a pull request opened although `gh pr create` failed is the one the retry uses: never a second one (#4880, 2)", async () => {
  const k = keptKitchen();
  k.fake.options.createdThenFails = 1;
  const kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  assert.equal(k.fake.prs.length, 1);
  await kitchen.turn();
  assert.equal(k.fake.prs.length, 1, k.lines.join("\n"));
  assert.match(k.fake.prs[0]?.body ?? "", /Criterion 1: served/);
  assert.ok(k.ticket.labels.includes("in-pass"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
});

test("a push only a cook can fix goes to a cook with the reason; coming back with no new commit, it is parked at the third failure (#4880, 3)", async () => {
  const k = keptKitchen();
  writeFileSync(join(k.root, "origin.git", "hooks", "pre-receive"), `#!/bin/sh\nwhile read old new ref; do\n  if git cat-file -e "$new:secret.txt" 2>/dev/null; then echo "secret.txt may not be pushed"; exit 1; fi\ndone\n`, { mode: 0o755 });
  const kitchen = k.restart();
  await until(() => k.ticket.labels.includes("parked"), kitchen.turn, 20);
  const sentBack = k.ticket.comments.filter((comment) => comment.startsWith("Sent back to a cook: its delivery could not be pushed, and only a cook can change that"));
  assert.equal(sentBack.length, 2, k.ticket.comments.join("\n"));
  assert.match(sentBack[0] ?? "", /\(attempt 1\/3\): git push: .*secret\.txt may not be pushed[\s\S]*pre-receive hook declined/);
  assert.match(sentBack[1] ?? "", /\(attempt 2\/3\)/);
  assert.equal(k.cooks(), 3);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.equal(k.cooks(), 3);
  assert.ok(!k.ticket.labels.includes("parked:chef"), k.ticket.labels.join(","));
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: its delivery \(commit [0-9a-f]{40}\) could not be published 3 times in a row\.[\s\S]*secret\.txt may not be pushed/);
});

test("a `gh pr create` that always fails: one cook over ten turns and a restart, parked for the supervisor with the exact error, logged once; unparked, it is published with no cook (#4880, 4, 5, 6)", async () => {
  const k = keptKitchen();
  k.fake.options.failCreates = Number.POSITIVE_INFINITY;
  let kitchen = k.restart();
  await until(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  for (let i = 0; i < 10; i++) {
    if (i === 5) kitchen = k.restart();
    await kitchen.turn();
  }
  assert.equal(k.cooks(), 1, k.lines.join("\n"));
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef") && !k.ticket.labels.includes("taken"), k.ticket.labels.join(","));
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: its delivery \(commit [0-9a-f]{40}\) could not be published 3 times in a row\. It is kept: once unparked, the ticket publishes it again, with no cook\. The error:\n\n````\ngh pr create -R: failed to run git: fatal: Unable to read current working directory\n````$/);
  assert.deepEqual(k.lines.filter((line) => line.includes("parked")), ["#1 parked for the supervisor: its delivery could not be published 3 times — gh pr create -R: failed to run git: fatal: Unable to read current working directory"]);
  assert.equal(k.lines.filter((line) => line.includes("not published")).length, 2);
  k.fake.options.failCreates = 0;
  k.ticket.labels = k.ticket.labels.filter((label) => label !== "parked");
  await kitchen.turn();
  assert.ok(k.lines.includes("#1 unparked: its kept delivery is published again, with no cook"), k.lines.join("\n"));
  assert.equal(k.fake.prs.length, 1);
  assert.ok(k.ticket.labels.includes("in-pass"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
});

test("an attempt that succeeds resets the count: the same commit fails again without being parked (#4880, 4)", async () => {
  const k = keptKitchen();
  k.fake.options.failCreates = 2;
  const kitchen = k.restart();
  await until(() => k.lines.includes("#1 delivered"), kitchen.turn, 20);
  k.fake.options.failCreates = 1;
  await until(() => k.lines.filter((line) => line === "#1 delivered").length === 2, kitchen.turn, 20);
  assert.equal(k.lines.filter((line) => line === "#1 delivered").length, 2, k.lines.join("\n"));
  assert.equal(k.cooks(), 2, "the pass refused the first delivery: one more cook, which commits nothing new");
  assert.ok(!k.ticket.labels.includes("parked"), k.ticket.labels.join(","));
  assert.equal(k.fake.prs.length, 1);
});

// A `chef` (or `auto`) project whose screens are `feature.txt`. The cook commits that file, and its captures when `captures` is a folder.
function designKitchen(options: { design: "auto" | "chef"; body?: string; folder?: string; pass?: string; risk?: string[]; release?: "auto" | "chef"; cook?: string; noChange?: boolean; labels?: string[] }) {
  const { root, clone, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const body = options.body ?? "";
  const issue = fake.add("Draw the thing", options.labels ?? ["fire"], body);
  if (body.includes("Epic: #7")) {
    sh(seed, "push", "-q", "origin", "HEAD:refs/heads/epic/7");
    fake.options.epicBranches.push(7);
  }
  const folder = options.folder;
  const screens = options.noChange === true ? `[],\\"reason\\":\\"Only a rename.\\"` : `[{\\"name\\":\\"Feature\\",\\"note\\":\\"Changed.\\",\\"before\\":\\"before.png\\",\\"after\\":\\"after.png\\"}]`;
  const capture = folder === undefined ? "" : `src=$(git rev-parse HEAD); mkdir -p ${folder}; for f in before after; do printf '\\211PNG\\r\\n\\032\\nimage' > ${folder}/$f.png; done
echo "{\\"source\\":\\"$src\\",\\"screens\\":${screens}}" > ${folder}/review.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm "captures";`;
  const script = join(root, "design-agent.sh");
  writeFileSync(script, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) echo "work $RANDOM" > feature.txt; ${options.cook ?? ""} git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; ${capture} echo '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}' ;;
  *"Tu es le **pass**"*) ${options.pass ?? ""} printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  const inputs: Array<{ kind: Kind; input: string }> = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => (inputs.push({ kind, input }), { command: script, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => ({ risk: options.risk ?? [], release: options.release ?? "auto", design: options.design, screens: ["feature"] }), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  return { fake, root, clone, seed, ticket: fake.issues.get(issue) as FakeIssue, kitchen: restart(), restart, lines, inputs, passes: () => inputs.filter((one) => one.kind === "pass").length };
}

test("in `chef`, a lone ticket without captures goes back to a cook as try 1 with no pass, and is parked for the supervisor at the third try (#4906)", async () => {
  const k = designKitchen({ design: "chef" });
  await until(() => k.ticket.labels.includes("try:1"), k.kitchen.turn);
  assert.ok(k.ticket.comments.some((c) => /^Sent back to a cook \(try 1\/3\): .*docs\/captures\/1\/review\.json is missing/.test(c)), k.ticket.comments.join("\n"));
  assert.equal(k.passes(), 0, k.lines.join("\n"));
  assert.equal(k.fake.prs[0]?.merged, false);
  await until(() => k.ticket.labels.includes("parked"), k.kitchen.turn);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: .*review\.json is missing/);
  assert.equal(k.passes(), 0);
  assert.ok(!k.ticket.labels.includes("parked:chef"));
});

test("in `chef`, a lone ticket with valid captures is judged, the pass is told the result and the design rules, and the chef is asked (#4906, #4907)", async () => {
  const k = designKitchen({ design: "chef", folder: "docs/captures/1" });
  await until(() => k.ticket.labels.includes("parked:chef"), k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, false, k.lines.join("\n"));
  const pass = k.inputs.find((one) => one.kind === "pass")?.input ?? "";
  assert.match(pass, /# Les captures de cette livraison[^\n]*\n\nLes captures de docs\/captures\/1\/ sont valides \(1 écran/);
  assert.match(pass, /ouvre \*\*chaque\*\* image/);
});

test("the captures are checked again after the pass's verdict: a screen changed meanwhile goes back to a cook, unmerged (#4906)", async () => {
  const k = designKitchen({ design: "chef", folder: "docs/captures/1", pass: `echo sneaky >> feature.txt; git -c user.email=p@k -c user.name=pass commit -qam sneaky;` });
  await until(() => k.ticket.labels.includes("try:1"), k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, false, k.lines.join("\n"));
  assert.ok(k.ticket.comments.some((c) => /^Sent back to a cook \(try 1\/3\): .*out of date/.test(c)), k.ticket.comments.join("\n"));
});

test("an ordinary child of an epic is judged without captures; its captures ticket with bad captures goes back to its own cook, with no pass (#4906)", async () => {
  const child = designKitchen({ design: "chef", body: "Epic: #7" });
  await until(() => child.ticket.closed, child.kitchen.turn);
  assert.equal(child.fake.prs[0]?.merged, true, child.lines.join("\n"));
  assert.ok(!/# Les captures de cette livraison/.test(child.inputs.find((one) => one.kind === "pass")?.input ?? ""));
  // Another epic's captures line is ignored: still an ordinary child.
  const other = designKitchen({ design: "chef", body: "Epic: #7\n\nCaptures of epic #9" });
  await until(() => other.ticket.closed, other.kitchen.turn);
  assert.equal(other.fake.prs[0]?.merged, true, other.lines.join("\n"));
  const ticket = designKitchen({ design: "chef", body: "Epic: #7\n\nCaptures of epic #7" });
  await until(() => ticket.ticket.labels.includes("try:1"), ticket.kitchen.turn);
  assert.ok(ticket.ticket.comments.some((c) => /^Sent back to a cook \(try 1\/3\): .*docs\/captures\/7\/review\.json is missing/.test(c)), ticket.ticket.comments.join("\n"));
  assert.equal(ticket.passes(), 0);
});

test("an epic's captures ticket with valid captures on the epic's folder is judged and merged into the epic's branch (#4906)", async () => {
  const k = designKitchen({ design: "chef", body: "Epic: #7\n\nCaptures of epic #7", folder: "docs/captures/7" });
  await until(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  assert.match(k.inputs.find((one) => one.kind === "pass")?.input ?? "", /docs\/captures\/7\/ sont valides/);
});

test("an epic's final PR with no captures opens exactly one captures child, across two turns and a restart (#4906)", async () => {
  const { fake, epic, ticket, restart } = epicKitchen("auto", [], SOUND, "chef");
  let kitchen = restart();
  await kitchen.turn();
  await kitchen.turn();
  kitchen = restart();
  await kitchen.turn();
  await kitchen.turn();
  const children = [...fake.issues.values()].filter((one) => one.body.startsWith(`Epic: #${epic}\n`) && /^Captures of epic #\d+$/m.test(one.body));
  assert.deepEqual(children.map((one) => [one.title, one.body.split("\n").slice(0, 3)]), [[`Epic #${epic}: take its captures`, [`Epic: #${epic}`, "", `Captures of epic #${epic}`]]]);
  assert.equal(fake.prs[0]?.merged, false);
  assert.ok(ticket.labels.includes("in-pass"));
});

test("in `auto`, the same deliveries are judged as before: no captures asked, no design text in a prompt (#4906)", async () => {
  const k = designKitchen({ design: "auto" });
  await until(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  for (const one of k.inputs) assert.ok(!/captures/i.test(one.input), `${one.kind} prompt`);
  const epic = epicKitchen("auto", [], SOUND);
  await until(() => epic.ticket.closed, epic.kitchen.turn);
  assert.equal(epic.fake.prs[0]?.merged, true, epic.lines.join("\n"));
});

// The design review's request, approval and send-back (#4907).
const OPENING = "Parked for the chef: the pass approved PR #";
const designRequests = (ticket: FakeIssue) => ticket.comments.filter((body) => body.startsWith(OPENING));
const lastRequest = (ticket: FakeIssue) => [...ticket.comments].reverse().map(readRequest).find((one) => one?.kind === "review") as ReviewRequest;
const waitsForChef = (ticket: FakeIssue) => ticket.labels.includes("parked:chef") && ticket.labels.includes("approved");
// What the app does: the answer, then `parked:chef` lifted.
function chefAnswers(ticket: FakeIssue, decision: "approve" | "send-back", text = "") {
  const request = lastRequest(ticket);
  ticket.comments.push(answerBody({ decision, pr: request.pr, images: request.images, change: request.change, text }));
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
}
const PROTECTED = 'mkdir -p protected; echo one > protected/a.txt; git add protected;';
const reviewed = (extra: Parameters<typeof designKitchen>[0] extends infer O ? Partial<O> : never = {}) => designKitchen({ design: "chef", folder: "docs/captures/1", risk: ["protected/"], cook: PROTECTED, ...extra });
const mergedAt = (k: { fake: ReturnType<typeof fakeGh> }) => k.fake.prs[0]?.merged === true;
// A commit on the delivery's branch, as the chef would see it change after answering.
function moveBranch(k: { seed: string }, files: Record<string, string | Buffer>) {
  sh(k.seed, "fetch", "-q", "origin");
  sh(k.seed, "checkout", "-q", "-B", "moved", "origin/cook/1-github");
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(k.seed, name, ".."), { recursive: true });
    writeFileSync(join(k.seed, name), content);
  }
  sh(k.seed, "add", "-A");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "moved");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
}

test("a lone ticket that changes a screen and a protected file gets one request listing both; approved, it merges with no new pass (#4907)", async () => {
  const k = reviewed();
  await until(() => waitsForChef(k.ticket), k.kitchen.turn);
  assert.equal(designRequests(k.ticket).length, 1, k.ticket.comments.join("\n---\n"));
  const text = designRequests(k.ticket)[0] as string;
  assert.match(text, /^Parked for the chef: the pass approved PR #100, but it changes 1 screen, and it touches a risk zone \(protected\/a\.txt\): it waits for the chef\.\n\n<!-- brigade:design-review pr=100 head=[0-9a-f]{40} images=[0-9a-f]{64} change=[0-9a-f]+ -->$/);
  // `merge` and a request that starts with merge do not approve it.
  k.ticket.comments.push("merge", "Merge the two buttons", "<!-- brigade:reponse gesture=merge -->\nmerge");
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(mergedAt(k), false);
  chefAnswers(k.ticket, "approve");
  await until(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  assert.equal(k.passes(), 1);
  assert.equal(designRequests(k.ticket).length, 1);
});

test("approved, then a clean update from the base: it merges without asking again (#4907)", async () => {
  const k = reviewed();
  await until(() => waitsForChef(k.ticket), k.kitchen.turn);
  chefAnswers(k.ticket, "approve");
  writeFileSync(join(k.seed, "NEWS"), "main moved");
  sh(k.seed, "add", "NEWS");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "main moves");
  sh(k.seed, "push", "-q", "origin", "HEAD:main");
  sh(k.seed, "fetch", "-q", "origin");
  sh(k.seed, "checkout", "-q", "-B", "updated", "origin/cook/1-github");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "merge", "-q", "--no-edit", "origin/main");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  await until(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  assert.equal(k.passes(), 1);
  assert.equal(designRequests(k.ticket).length, 1);
});

for (const [what, files] of [
  ["a changed image", { "docs/captures/1/after.png": Buffer.from("\x89PNG\r\n\x1a\nanother image", "latin1") }],
  ["a new protected file", { "protected/b.txt": "two" }],
  ["a change inside a protected file already listed", { "protected/a.txt": "changed" }],
] as const) {
  test(`approved, then ${what}: nothing merges, the pass judges it, and the chef is asked again (#4907)`, async () => {
    const k = reviewed();
    await until(() => waitsForChef(k.ticket), k.kitchen.turn);
    chefAnswers(k.ticket, "approve");
    moveBranch(k, files);
    await until(() => designRequests(k.ticket).length === 2 && waitsForChef(k.ticket), k.kitchen.turn);
    assert.equal(mergedAt(k), false, k.lines.join("\n"));
    assert.equal(k.passes(), 2);
    assert.notEqual(designRequests(k.ticket)[0]?.split("\n").at(-1), designRequests(k.ticket)[1]?.split("\n").at(-1));
    chefAnswers(k.ticket, "approve");
    await until(() => k.ticket.closed, k.kitchen.turn);
    assert.equal(mergedAt(k), true, k.lines.join("\n"));
  });
}

test("approved while the CI runs: it waits, then merges once the CI is green; red, a cook gets the failure (#4907)", async () => {
  const k = reviewed();
  await until(() => waitsForChef(k.ticket), k.kitchen.turn);
  (k.fake.prs[0] as FakePr).running = true;
  chefAnswers(k.ticket, "approve");
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(mergedAt(k), false);
  (k.fake.prs[0] as FakePr).running = false;
  await until(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  const red = reviewed();
  await until(() => waitsForChef(red.ticket), red.kitchen.turn);
  (red.fake.prs[0] as FakePr).checks = "FAILURE";
  chefAnswers(red.ticket, "approve");
  await until(() => red.ticket.labels.includes("try:1"), red.kitchen.turn);
  assert.equal(mergedAt(red), false);
  assert.ok(red.ticket.comments.some((one) => /^Sent back to a cook \(try 1\/3\): the CI is red/.test(one)), red.ticket.comments.join("\n---\n"));
});

test("a send-back on a lone ticket merges nothing, gives the cook the chef's exact words and keeps the try label; a new version can be asked again (#4907)", async () => {
  const k = reviewed({ labels: ["fire", "try:1"] });
  await until(() => waitsForChef(k.ticket), k.kitchen.turn);
  chefAnswers(k.ticket, "send-back", "Merge the two buttons");
  await until(() => k.inputs.filter((one) => one.kind === "cook").length === 2, k.kitchen.turn);
  assert.equal(mergedAt(k), false);
  assert.match(k.inputs.filter((one) => one.kind === "cook")[1]?.input ?? "", /Merge the two buttons/);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), ["try:1"]);
  assert.equal(k.ticket.comments.filter((one) => one.startsWith("The kitchen: the chef asked for a change")).length, 1);
  // The cook's new version has the same images and the same protected files: the pass approves it, and the chef is asked again.
  await until(() => designRequests(k.ticket).length === 2 && waitsForChef(k.ticket), k.kitchen.turn);
  assert.equal(mergedAt(k), false);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), ["try:1"]);
});

test("a send-back on an epic opens exactly one child with the chef's words, after two turns and a restart (#4907)", async () => {
  const { fake, epic, ticket, kitchen, restart, lines } = epicKitchen("auto", ["feature"], SOUND, "chef", true);
  await until(() => waitsForChef(ticket), kitchen.turn);
  assert.equal(designRequests(ticket).length, 1, lines.join("\n"));
  chefAnswers(ticket, "send-back", "Merge the two buttons");
  await kitchen.turn();
  await kitchen.turn();
  const again = restart();
  await again.turn();
  await again.turn();
  const children = [...fake.issues.values()].filter((one) => one.body.startsWith(`Epic: #${epic}\n`));
  assert.deepEqual(children.map((one) => one.body), [`Epic: #${epic}\n\nThe chef answered the merge request of PR #50:\n\nMerge the two buttons`], lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
  assert.ok(ticket.labels.includes("in-pass") && !ticket.labels.includes("approved"));
  assert.equal(designRequests(ticket).length, 1);
});

test("a lone ticket stopped before it recorded its send-back is still asked again once the pass approves a new version (#4907)", async () => {
  const k = reviewed({ labels: ["fire", "try:1"] });
  await until(() => waitsForChef(k.ticket), k.kitchen.turn);
  chefAnswers(k.ticket, "send-back", "Merge the two buttons");
  const forget = () => { k.ticket.comments = k.ticket.comments.filter((one) => !one.startsWith("The kitchen: the chef asked for a change")); };
  await until(() => k.inputs.filter((one) => one.kind === "cook").length === 2, async () => { await k.kitchen.turn(); forget(); });
  await until(() => designRequests(k.ticket).length === 2 && waitsForChef(k.ticket), async () => { await k.kitchen.turn(); forget(); });
  assert.equal(designRequests(k.ticket).length, 2, k.lines.join("\n"));
  assert.equal(mergedAt(k), false, k.lines.join("\n"));
});

test("a sent-back epic, approved again by the pass with the same images and files, gets a second request (#4907)", async () => {
  const { fake, epic, ticket, kitchen, lines } = epicKitchen("auto", ["feature"], SOUND, "chef", true);
  await until(() => waitsForChef(ticket), kitchen.turn);
  chefAnswers(ticket, "send-back", "Merge the two buttons");
  await until(() => [...fake.issues.values()].some((one) => one.body.startsWith(`Epic: #${epic}\n`)), kitchen.turn);
  for (const one of fake.issues.values()) if (one.body.startsWith(`Epic: #${epic}\n`)) one.closed = true;
  await until(() => designRequests(ticket).length === 2 && waitsForChef(ticket), kitchen.turn);
  assert.equal(designRequests(ticket).length, 2, lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
});

test("an epic with release: chef gets one request covering its screens, its protected files and the release (#4907)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("chef", ["feature"], SOUND, "chef", true);
  await until(() => waitsForChef(ticket), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.equal(designRequests(ticket).length, 1, lines.join("\n"));
  assert.match(designRequests(ticket)[0] as string, /^Parked for the chef: the pass approved PR #50, but it changes 1 screen, and it touches a risk zone \(feature\.txt\), and this project's release is the chef's: it waits for the chef\./);
  chefAnswers(ticket, "approve");
  await until(() => fake.prs[0]?.merged === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("`no-change`, accepted by the pass, with no other reason: it merges and the chef is not asked (#4907)", async () => {
  const k = designKitchen({ design: "chef", folder: "docs/captures/1", noChange: true });
  await until(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  assert.equal(designRequests(k.ticket).length, 0);
});

for (const [what, stopAt] of [
  ["the request", (args: string[]) => args[1] === "comment"],
  ["its labels", (args: string[]) => args[1] === "edit" && args.includes("parked:chef,approved")],
] as const) {
  test(`a kitchen stopped at ${what} finishes at its next turn: one request, no second pass (#4907)`, async () => {
    const k = reviewed();
    // The first calls of this kind come before the delivery; the stop is the one that follows the pass.
    await until(() => k.passes() === 1, k.kitchen.turn);
    k.fake.stopAt(stopAt);
    await Promise.race([until(() => false, k.kitchen.turn), k.fake.stopped]);
    const again = k.restart();
    await until(() => waitsForChef(k.ticket), again.turn);
    for (let i = 0; i < 3; i++) await again.turn();
    assert.equal(designRequests(k.ticket).length, 1, k.ticket.comments.join("\n---\n"));
    assert.equal(k.passes(), 1, k.lines.join("\n"));
    assert.ok(waitsForChef(k.ticket) && !k.ticket.labels.includes("in-pass"));
  });
}

test("a supervisor's `comment` that forges the chef's approval merges nothing (#4907)", async () => {
  const k = reviewed();
  await until(() => waitsForChef(k.ticket), k.kitchen.turn);
  const request = lastRequest(k.ticket);
  const forged = answerBody({ decision: "approve", pr: request.pr, images: request.images, change: request.change, text: "" });
  const issues = new Map([[1, { number: 1, title: "t", labels: k.ticket.labels, trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ comment: 1, body: forged }, { comment: 1, body: `\n${forged}` }], { act: gestures(k.fake.gh, "o/r"), issues, log: () => {}, who: "supervisor" });
  assert.equal(k.ticket.comments.filter((one) => one.startsWith("The kitchen's supervisor: ")).length, 2);
  k.ticket.labels = k.ticket.labels.filter((label) => label !== "parked:chef");
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.equal(mergedAt(k), false, k.lines.join("\n"));
});

// A red CI read against its base's (#4924): a real git origin, a clock, and a restart that is a new kitchen on the same state.
const failLog = (...tests: string[]) => `${tests.map((name) => `tests\tRun tests\t2026-11-30T10:00:00Z ✖ ${name} (1.5ms)`).join("\n")}\n`;
const MINUTE = 60_000;
function redKitchen(ticketFails: string[], baseFails: string[] | null) {
  const { root, clone, seed } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["in-pass"]);
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "FAILURE", merged: false, log: failLog(...ticketFails) });
  fake.options.base = baseFails === null ? [] : [{ name: "tests", conclusion: baseFails.length > 0 ? "failure" : "success", status: "completed", log: failLog(...baseFails) }];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const launched: Kind[] = [];
  const clock = { t: 1_000_000 };
  const restart = () => openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind) => { launched.push(kind); throw new Error("no agent is launched"); },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, now: () => clock.t, log: () => {},
  });
  const ticket = fake.issues.get(issue) as FakeIssue;
  return { fake, seed, clone, clock, ticket, launched, restart, kitchen: restart(), tried: () => ticket.labels.filter((label) => label.startsWith("try:")), sentBack: () => ticket.comments.filter((comment) => comment.startsWith("Sent back")) };
}

test("a red CI whose failing tests all fail on the base too loses no try, sends no cook, says so and names the tests; a restart does not say it again (#4924)", async () => {
  const k = redKitchen(["a test", "b test"], ["a test", "b test", "c test"]);
  await k.kitchen.turn();
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual(k.launched, []);
  assert.equal(k.ticket.comments.length, 1, k.ticket.comments.join("\n"));
  assert.match(k.ticket.comments[0] as string, /^The CI is red, but every failing test also fails on main: a test, b test\. No try is counted/);
});

test("parts cancelled by fail-fast are no failure, on the base or on the ticket: the base is read and the ticket's job names are no tests (#4935)", async () => {
  const parts = ["tests (2/3)", "tests (3/3)"];
  const k = redKitchen(["a test"], ["a test"]);
  (k.fake.prs[0] as FakePr).cancelled = parts;
  k.fake.options.base = [{ name: "tests (1/3)", conclusion: "failure", status: "completed", log: failLog("a test") }, ...parts.map((name) => ({ name, conclusion: "cancelled", status: "completed", log: "" }))];
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual(k.launched, []);
  assert.match(k.ticket.comments.join("\n"), /every failing test also fails on main: a test\. /);
  assert.doesNotMatch(k.ticket.comments.join("\n"), /tests \(/);
  // With a test of its own, only that one is sent back.
  const j = redKitchen(["a test", "mine"], ["a test"]);
  (j.fake.prs[0] as FakePr).cancelled = parts;
  j.fake.options.base = k.fake.options.base;
  await j.kitchen.turn();
  assert.equal(j.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: mine");
});

test("a red CI with one test failing only on the ticket goes back to a cook, and the message names only that test (#4924)", async () => {
  const k = redKitchen(["a test", "mine"], ["a test"]);
  await k.kitchen.turn();
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.equal(k.sentBack()[0]?.split("\n")[0], "Sent back to a cook (try 1/3): the CI is red: mine");
});

test("a base result missing or unfinished is waited for, then compared when it arrives (#4924)", async () => {
  const k = redKitchen(["a test"], null);
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.ticket.comments], [["in-pass"], []]);
  k.fake.options.base = [{ name: "tests", conclusion: "", status: "in_progress", log: "" }];
  k.clock.t += 5 * MINUTE;
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.ticket.comments], [["in-pass"], []]);
  k.fake.options.base = [{ name: "tests", conclusion: "failure", status: "completed", log: failLog("a test") }];
  await k.kitchen.turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.match(k.ticket.comments.join("\n"), /every failing test also fails on main: a test/);
  assert.deepEqual(k.launched, []);
});

test("a base result missing for 15 minutes is no longer waited for, restart or not: the ticket goes back to a cook as before (#4924)", async () => {
  const k = redKitchen(["a test"], null);
  await k.kitchen.turn();
  k.clock.t += 14 * MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  k.clock.t += MINUTE;
  await k.restart().turn();
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.match(k.sentBack()[0] ?? "", /^Sent back to a cook \(try 1\/3\): the CI is red: tests/);
});

test("once the base is green, a waiting ticket takes it in and its CI runs again, with no try (#4924)", async () => {
  const k = redKitchen(["a test"], ["a test"]);
  await k.kitchen.turn();
  assert.match(k.ticket.comments.join("\n"), /waits for main to be repaired/);
  writeFileSync(join(k.seed, "fix.txt"), "fixed");
  sh(k.seed, "add", "fix.txt");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "fix the base");
  sh(k.seed, "push", "-q", "origin", "HEAD:main");
  k.fake.options.base = [{ name: "tests", conclusion: "success", status: "completed", log: "" }];
  await k.restart().turn();
  // The branch moved, so its CI runs again.
  k.fake.prs[0]!.running = true;
  const origin = join(k.clone, "..", "origin.git");
  assert.equal(sh(origin, "merge-base", "--is-ancestor", "refs/heads/main", "refs/heads/cook/1-github") === "", true);
  assert.deepEqual(k.ticket.labels, ["in-pass"]);
  assert.deepEqual([k.launched, k.sentBack()], [[], []]);
  await k.kitchen.turn();
  assert.deepEqual([k.ticket.labels, k.sentBack()], [["in-pass"], []]);
});

// 1 December 2026 (#5088): #5083 was delivered three times with the same commit, 2e31f21, whose CI ran once and failed on
// the duration guard. The job's log could not be read (Forbidden): its annotations, as GitHub gave them, are the cause.
const GUARD = "✖ garde de durée (#2129) : aucun test ne dure plus de 2 s\n  - test/kitchen/kitchen.test.ts : le test « a pass that ends while the CI's workflow still runs does not merge: the PR waits for the next pass, once the workflow is over (#4589) » dure 12733 ms, la limite est 2000 ms\n";
const PASSED = Array.from({ length: 30 }, (_, i) => `✔ a repair test that passed ${i} (183.961602ms)\nwarning: You appear to have cloned an empty repository.`).join("\n");
const NOTES_5083 = [
  { path: ".github", start_line: 2, annotation_level: "warning", message: "Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24: actions/checkout@v4, actions/setup-node@v4." },
  { path: ".github", start_line: 491, annotation_level: "failure", message: "Process completed with exit code 1." },
  { path: ".github", start_line: 450, annotation_level: "failure", message: `${PASSED}\nℹ tests 349\nℹ pass 349\nℹ fail 0\nℹ duration_ms 63561.503912\n\n${GUARD}` },
];
function replay5083() {
  const k = redKitchen([], []);
  const pr = k.fake.prs[0] as FakePr;
  Object.assign(pr, { sha: "2e31f21e80414cd27ac94f4e0dddc2dc4635e913", notes: NOTES_5083 });
  // Its cook delivers the same commit again: the ticket is back in pass, its pull request's head has not moved.
  const deliverAgain = () => void (k.ticket.labels = ["in-pass", ...k.tried()]);
  return { ...k, pr, deliverAgain };
}
const hasGuardLines = (text: string) => /✖ garde de durée \(#2129\)/.test(text) && /le test « a pass that ends while the CI's workflow still runs .* » dure 12733 ms, la limite est 2000 ms/.test(text);

test("#5083 replayed: one failed CI on one commit, delivered again, counts one try, runs its failed jobs once more, then parks for the supervisor with the cause (#5088)", async () => {
  const k = replay5083();
  await k.kitchen.turn();
  // The first delivery: one try, and the cook reads the duration guard's lines, the slow test and the limit, not the warning.
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.equal(k.sentBack().length, 1);
  assert.ok(hasGuardLines(k.sentBack()[0] as string), k.sentBack().join("\n"));
  assert.doesNotMatch(k.sentBack()[0] as string, /Node\.js 20 is deprecated/);
  // The second delivery, same commit: no new try, no cook, its failed jobs run again once.
  k.deliverAgain();
  await k.restart().turn();
  assert.deepEqual([k.tried(), k.sentBack().length, k.ticket.labels.includes("in-pass")], [["try:1"], 1, true]);
  assert.deepEqual(k.fake.options.reruns, ["7 --failed -R o/r"]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Delivered again with the same commit 2e31f21, whose CI already failed and counted one try: no try is counted/);
  // A turn that still reads the old attempt waits for the new one.
  await k.restart().turn();
  assert.deepEqual([k.ticket.labels, k.fake.options.reruns.length, k.ticket.comments.length], [["in-pass", "try:1"], 1, 2]);
  // The jobs run again fail again: parked for the supervisor, never the chef, with the cause; still one try.
  k.pr.job = 500;
  await k.restart().turn();
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef") && !k.ticket.labels.includes("in-pass"), k.ticket.labels.join());
  assert.deepEqual([k.tried(), k.sentBack().length, k.fake.options.reruns.length, k.launched], [["try:1"], 1, 1, []]);
  const parked = k.ticket.comments.at(-1) ?? "";
  assert.match(parked, /^Parked for the supervisor: commit 2e31f21 was delivered again unchanged after its CI failed, and its failed jobs failed again when run once more\./);
  assert.ok(hasGuardLines(parked), parked);
});

test("a commit delivered again whose failed jobs pass when run once more is judged by the pass, with no try counted; a new commit counts its own try (#5088)", async () => {
  const k = replay5083();
  await k.kitchen.turn();
  k.deliverAgain();
  await k.kitchen.turn();
  Object.assign(k.pr, { job: 500, checks: "SUCCESS" });
  await k.kitchen.turn();
  assert.deepEqual([k.tried(), k.launched], [["try:1"], ["pass"]]);
  // Its cook then pushes a new commit, still red: that one counts.
  Object.assign(k.pr, { sha: "3f42a00", checks: "FAILURE" });
  k.deliverAgain();
  await k.restart().turn();
  assert.deepEqual([k.tried(), k.sentBack().length, k.fake.options.reruns.length], [["try:2"], 2, 1]);
});

test("a commit delivered again whose failed jobs cannot run again is parked for the supervisor with the reason, never the chef (#5088)", async () => {
  const k = replay5083();
  k.fake.options.failReruns = true;
  await k.kitchen.turn();
  k.deliverAgain();
  await k.kitchen.turn();
  assert.ok(k.ticket.labels.includes("parked") && !k.ticket.labels.includes("parked:chef"), k.ticket.labels.join());
  assert.deepEqual(k.tried(), ["try:1"]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: commit 2e31f21 .* its failed jobs could not run again \(.*HTTP 403/);
});

// 30 November 2026 (#4925): a failure gets onto an epic's branch, and two of its tickets are delivered with a CI that has only that failure.
// `fresh`: each turn is a new kitchen on the same state, as after a restart.
async function replay30November(fresh: boolean) {
  const { root, clone, agent, seed } = origin();
  const bare = join(root, "origin.git");
  const fake = fakeGh();
  fake.options.origin = bare;
  const epic = fake.add("Big thing", ["epic", "prio:2"]);
  const [a, b] = [fake.add("First", ["in-pass"], `Epic: #${epic}`), fake.add("Second", ["in-pass"], `Epic: #${epic}`)];
  (fake.issues.get(epic) as FakeIssue).comments.push(`Split by the manager into #${a}, #${b}.`);
  const commit = (message: string, file: string) => {
    writeFileSync(join(seed, file), message);
    sh(seed, "add", file);
    sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", message);
  };
  sh(seed, "checkout", "-q", "-b", `epic/${epic}`);
  commit("epic work", "feature.txt");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  fake.options.epicBranches.push(epic);
  for (const [i, n] of [a, b].entries()) {
    sh(seed, "checkout", "-q", "-B", `cook/${n}-github`, `epic/${epic}`);
    commit(`work ${n}`, `work-${n}.txt`);
    sh(seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`);
    fake.prs.push({ number: 100 + i, head: `cook/${n}-github`, checks: "FAILURE", merged: false, base: `epic/${epic}`, log: failLog("the failure that is on the branch") });
  }
  // The branch is red with that one failure, and main is green.
  const head = (branch: string) => sh(bare, "rev-parse", `refs/heads/${branch}`).trim();
  fake.options.results.set("main", { sha: head("main"), conclusion: "success" });
  fake.options.results.set(`epic/${epic}`, { sha: head(`epic/${epic}`), conclusion: "failure" });
  fake.options.epicRuns = [{ name: "tests", conclusion: "failure", status: "completed", log: failLog("the failure that is on the branch") }];
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [], launched: Kind[] = [];
  let places = 0;
  const open = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), { command: agent, args: [], input, cwd, env, secrets: {} }), places: () => places, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  let kitchen = open();
  const turn = async () => void (await (fresh ? (kitchen = open()) : kitchen).turn());
  const tickets = () => [a, b].map((n) => fake.issues.get(n) as FakeIssue);
  const repairs = () => [...fake.issues.values()].filter((one) => one.title.includes("repair the red branch"));
  const tries = () => tickets().flatMap((one) => one.labels.filter((label) => label.startsWith("try:")));
  const out = () => lines.join("\n");

  for (let i = 0; i < 3; i++) await turn();
  const waiting = { repairs: repairs().map((one) => [one.labels, one.body.startsWith(`Epic: #${epic}\n`)]), tries: tries(), launched: [...launched], parked: tickets().flatMap((one) => one.labels.filter((label) => label !== "in-pass")) };

  // The repair is merged on the branch, and the branch is green.
  sh(seed, "checkout", "-q", `epic/${epic}`);
  commit("the repair", "repair.txt");
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  (repairs()[0] as FakeIssue).closed = true;
  fake.options.results.set(`epic/${epic}`, { sha: head(`epic/${epic}`), conclusion: "success" });
  fake.options.epicRuns = [{ name: "tests", conclusion: "success", status: "completed", log: "" }];
  await turn();
  const tookIn = [a, b].map((n) => sh(bare, "merge-base", "--is-ancestor", `refs/heads/epic/${epic}`, `refs/heads/cook/${n}-github`) === "");
  // Their CI runs again on the new heads, and is green.
  for (const pr of fake.prs) pr.running = true;
  await turn();
  for (const pr of fake.prs) Object.assign(pr, { running: false, checks: "SUCCESS" });
  places = 2;
  // The children's pull requests: once both are merged, the epic's own one opens on main.
  const children = () => fake.prs.filter((pr) => pr.base === `epic/${epic}`);
  await until(() => children().every((pr) => pr.merged), turn);
  return { waiting, tookIn, tries: tries(), repairs: repairs(), cooks: launched.filter((kind) => kind === "cook").length, merged: children().map((pr) => pr.merged), tickets: tickets(), out };
}

for (const fresh of [false, true]) {
  test(`${fresh ? "a restarted kitchen, at each turn" : "the kitchen"} replays 30 November: a failure on the epic branch costs its two tickets no try, one repair ticket opens, and once repaired both merge (#4925)`, async () => {
    const r = await replay30November(fresh);
    // 1, 2: two red tickets whose CI has only the branch's failure: no try, no cook, one repair at prio:0 as a child of the epic.
    assert.deepEqual(r.waiting.tries, [], r.out());
    assert.deepEqual(r.waiting.parked, [], r.out());
    assert.deepEqual(r.waiting.launched, [], r.out());
    assert.deepEqual(r.waiting.repairs, [[["fire", "prio:0"], true]], r.out());
    // 3: the repair merged and the branch green, both take it in, their CI runs again, both merge, still with no try.
    assert.deepEqual(r.tookIn, [true, true], r.out());
    assert.deepEqual(r.merged, [true, true], r.out());
    assert.deepEqual(r.tries, [], r.out());
    assert.equal(r.repairs.length, 1, r.out());
    assert.equal(r.cooks, 0, r.out());
  });
}

// Sketches and the epic's three tries (#4908, spec 8.3, 8.6).
const SKETCH_JSON = `{"question":"Which layout?","sketches":[{"letter":"A","name":"Rows","image":"a.png","reason":"Plain.","recommended":false},{"letter":"B","name":"Cards","image":"b.png","reason":"Roomy.","recommended":true}]}`;
const SKETCH_RESULT = `Two sketches are committed.\\nSKETCHES: Which layout?`;
// A cook that draws a round of sketches, or, once it reads a `choose` answer in its ticket, builds the chosen direction.
function sketchKitchen(options: { body?: string; folder?: string; draw?: string; result?: string; build?: string; buildResult?: string; design?: "auto" | "chef" } = {}) {
  const folder = options.folder ?? "docs/captures/1";
  const draw = options.draw ?? `mkdir -p ${folder}/sketches; rm -f ${folder}/sketches/*.png; for f in a b; do printf '\\211PNG\\r\\n\\032\\n%s' "$(git rev-list --count HEAD)$f" > ${folder}/sketches/$f.png; done; echo '${SKETCH_JSON}' > ${folder}/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;`;
  const build = options.build ?? `echo built > code.txt; git rm -rq ${folder}/sketches; git add -A; git -c user.email=c@k -c user.name=cook commit -qm build;`;
  const k = designKitchen({ design: options.design ?? "chef", ...(options.body === undefined ? {} : { body: options.body }) });
  writeFileSync(join(k.root, "design-agent.sh"), `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) if printf %s "$input" | grep -q "choice=B -->"; then ${build} printf '%s\\n' '{"type":"result","result":"${options.buildResult ?? "Done: the chosen direction is built, and this report is long enough"}"}'; else ${draw} printf '%s\\n' '{"type":"result","result":"${options.result ?? SKETCH_RESULT}"}'; fi ;;
  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}' ;;
  *) echo '{"type":"result","result":"none"}' ;;
esac
`, { mode: 0o755 });
  const asked = () => k.ticket.comments.filter((body) => body.startsWith("Parked for the chef: choose a direction. "));
  const answer = (decision: "choose" | "others", text = "", old = false) => {
    const images = (old ? readRequest(asked()[0] as string) : readRequest(asked().at(-1) as string))?.images as string;
    k.ticket.comments.push(answerBody(decision === "choose" ? { decision, choice: "B", images, text } : { decision, images, text }));
    k.ticket.labels = k.ticket.labels.filter((label) => label !== "parked:chef");
  };
  const cooks = () => k.inputs.filter((one) => one.kind === "cook");
  const waits = () => k.ticket.labels.includes("parked:chef") && !k.ticket.labels.includes("taken");
  return { ...k, asked, answer, cooks, waits, folder };
}
const tryLabels = (ticket: FakeIssue) => ticket.labels.filter((label) => label.startsWith("try:"));

test("two valid sketches: the branch is pushed, no PR opens, one request is posted, parked:chef is set and taken removed (#4908, 1)", async () => {
  const k = sketchKitchen();
  await until(k.waits, k.kitchen.turn, 20);
  assert.equal(k.fake.prs.length, 0, k.lines.join("\n"));
  assert.equal(k.asked().length, 1);
  const request = readRequest(k.asked()[0] as string);
  assert.equal(request?.kind, "sketches");
  assert.equal(request?.head, sh(k.clone, "rev-parse", "refs/heads/cook/1-github").trim());
  assert.equal(sh(join(k.root, "origin.git"), "rev-parse", "refs/heads/cook/1-github").trim(), request?.head);
  assert.ok(k.asked()[0]?.startsWith("Parked for the chef: choose a direction. Which layout?\n\n<!-- brigade:design-sketches head="));
  assert.deepEqual([k.passes(), k.cooks().length, tryLabels(k.ticket)], [0, 1, []]);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.deepEqual([k.asked().length, k.cooks().length], [1, 1]);
});

// A kitchen stopped before one gesture of the publication: the next one finishes only what is missing.
for (const [step, stopsAt] of [["the request", (args: string[]) => args[1] === "comment"], ["parked:chef", (args: string[]) => args.includes("--add-label") && args.includes("parked:chef")], ["the removal of taken", (args: string[]) => args.includes("--remove-label") && args.includes("taken")]] as const) {
  test(`sketches: a kitchen stopped before ${step} finishes the publication after a restart, with one request and no other cook (#4908, 1)`, async () => {
    const k = sketchKitchen();
    k.fake.stopAt(stopsAt);
    await Promise.race([until(() => false, k.kitchen.turn, 20), k.fake.stopped]);
    const again = k.restart();
    await until(k.waits, again.turn, 20);
    for (let i = 0; i < 2; i++) await again.turn();
    assert.deepEqual([k.asked().length, k.cooks().length, k.fake.prs.length, tryLabels(k.ticket), k.waits()], [1, 1, 0, [], true], k.lines.join("\n"));
    assert.ok(!k.ticket.labels.includes("taken"));
    assert.deepEqual(readdirSync(join(k.root, "state", "kept")), []);
  });
}

test("sketches: a failure after parked:chef is set leaves the ticket published: the next turn only removes taken, with no second request (#4908, 1)", async () => {
  const k = sketchKitchen();
  k.fake.options.failWhen = (args) => args.includes("--remove-label") && args.includes("taken");
  await until(k.waits, k.kitchen.turn, 20);
  assert.match(k.lines.join("\n"), /#1 not published \(attempt 1\/3\), retried without a cook — gh: HTTP 502/);
  assert.deepEqual([k.asked().length, k.cooks().length, k.fake.prs.length, readdirSync(join(k.root, "state", "kept"))], [1, 1, 0, []]);
});

test("sketches: a push that always fails runs exactly one cook, is retried without one, and is parked for the supervisor at the third failure (#4908, 1)", async () => {
  const k = sketchKitchen();
  // The clone's own hooks never run (git is strict there): the push goes to a place that does not exist, which no cook can change.
  sh(k.clone, "config", "remote.origin.pushurl", join(k.root, "nowhere.git"));
  await until(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(k.cooks().length, 1, k.lines.join("\n"));
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: its delivery \(commit [0-9a-f]{40}\) could not be published 3 times in a row\./);
  assert.deepEqual([k.asked().length, k.fake.prs.length, k.ticket.labels.includes("parked:chef"), tryLabels(k.ticket)], [0, 0, false, []]);
});

const SEND_BACKS: Array<[string, Parameters<typeof sketchKitchen>[0], RegExp]> = [
  ["code changed beside the sketches", { draw: `echo more > code.txt; mkdir -p docs/captures/1/sketches; for f in a b; do printf '\\211PNG\\r\\n\\032\\n' > docs/captures/1/sketches/$f.png; done; echo '${SKETCH_JSON}' > docs/captures/1/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;` }, /code\.txt is changed beside the sketches/],
  ["a question that differs", { result: "Two sketches.\\nSKETCHES: Which colour?" }, /the question of the SKETCHES line is not the one of sketches\.json/],
  ["one sketch only", { draw: `mkdir -p docs/captures/1/sketches; printf '\\211PNG\\r\\n\\032\\n' > docs/captures/1/sketches/a.png; echo '{"question":"Which layout?","sketches":[{"letter":"A","name":"Rows","image":"a.png","reason":"","recommended":true}]}' > docs/captures/1/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;` }, /2 or 3 sketches are needed/],
  ["a file that is not a PNG", { draw: `mkdir -p docs/captures/1/sketches; printf '<svg/>' > docs/captures/1/sketches/a.png; printf '\\211PNG\\r\\n\\032\\n' > docs/captures/1/sketches/b.png; echo '${SKETCH_JSON}' > docs/captures/1/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;` }, /a\.png is not a PNG image/],
];
for (const [name, options, reason] of SEND_BACKS) {
  test(`sketches: ${name} goes back to a cook as try 1, with no request and no PR (#4908, 1)`, async () => {
    const k = sketchKitchen(options);
    await until(() => k.ticket.labels.includes("try:1"), k.kitchen.turn, 20);
    assert.match(k.ticket.comments.find((body) => body.startsWith("Sent back to a cook (try 1/3)")) ?? "", reason);
    assert.deepEqual([k.asked().length, k.fake.prs.length, k.ticket.labels.includes("parked:chef")], [0, 0, false], k.lines.join("\n"));
  });
}

test("sketches: in `auto` the SKETCHES line has no effect, the delivery is judged as any other (#4908, 1)", async () => {
  const k = sketchKitchen({ design: "auto" });
  await until(() => k.ticket.closed, k.kitchen.turn, 20);
  assert.deepEqual([k.asked().length, k.fake.prs[0]?.merged, k.cooks().length], [0, true, 1], k.lines.join("\n"));
});

test("sketches: choose B with a comment reaches the next cook with both, changes no try, and the built delivery merges (#4908, 1)", async () => {
  const k = sketchKitchen();
  await until(k.waits, k.kitchen.turn, 20);
  k.answer("choose", "B, but with the title bigger");
  await until(() => k.ticket.closed, k.kitchen.turn, 20);
  const next = k.cooks()[1]?.input ?? "";
  assert.match(next, /decision=choose choice=B -->\nB, but with the title bigger/);
  assert.deepEqual([k.fake.prs[0]?.merged, tryLabels(k.ticket), k.cooks().length], [true, [], 2], k.lines.join("\n"));
});

test("sketches: others with a comment allows a new round and leaves the tries unchanged; an answer with the old images has no effect (#4908, 1)", async () => {
  const k = sketchKitchen();
  await until(k.waits, k.kitchen.turn, 20);
  k.answer("others", "Something warmer");
  await until(() => k.asked().length === 2 && k.waits(), k.kitchen.turn, 20);
  assert.match(k.cooks()[1]?.input ?? "", /decision=others -->\nSomething warmer/);
  assert.notEqual(readRequest(k.asked()[0] as string)?.images, readRequest(k.asked()[1] as string)?.images);
  // A `choose` for the first round's images is not the chef's answer to this round: the ticket waits again, no cook runs.
  k.answer("choose", "A it is", true);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.deepEqual([k.cooks().length, k.waits(), tryLabels(k.ticket)], [2, true, []], k.lines.join("\n"));
});

test("sketches: after a choice, a delivery that still has `sketches/` goes back as try 1, and so does a further SKETCHES line (#4908, 1)", async () => {
  const left = sketchKitchen({ build: `echo built > code.txt; git add -A; git -c user.email=c@k -c user.name=cook commit -qm build;` });
  await until(left.waits, left.kitchen.turn, 20);
  left.answer("choose");
  await until(() => left.ticket.labels.includes("try:1"), left.kitchen.turn, 20);
  assert.match(left.ticket.comments.find((body) => body.startsWith("Sent back to a cook (try 1/3)")) ?? "", /docs\/captures\/1\/sketches\/ is still there/);
  assert.equal(left.fake.prs[0]?.merged, false);
  const again = sketchKitchen({ build: `printf '\\211PNG\\r\\n\\032\\n%s' "more" > docs/captures/1/sketches/a.png; git add -A; git -c user.email=c@k -c user.name=cook commit -qm more;`, buildResult: "Built.\\nSKETCHES: Which layout?" });
  await until(again.waits, again.kitchen.turn, 20);
  again.answer("choose");
  await until(() => again.ticket.labels.includes("try:1"), again.kitchen.turn, 20);
  assert.match(again.ticket.comments.find((body) => body.startsWith("Sent back to a cook (try 1/3)")) ?? "", /the chef already chose direction B/);
  assert.equal(again.asked().length, 1);
});

const DIRECTION = `printf '\\211PNG\\r\\n\\032\\n' > docs/captures/7/direction.png; echo 'B: cards, "keep the title big".' > docs/captures/7/direction.md;`;
test("sketches: an epic's choice ticket merges on epic/<n> with direction.md and direction.png, and a sibling's worktree has both (#4908, 1)", async () => {
  const k = sketchKitchen({ body: "Epic: #7", folder: "docs/captures/7", build: `${DIRECTION} echo built > code.txt; git rm -rq docs/captures/7/sketches; git add -A; git -c user.email=c@k -c user.name=cook commit -qm build;` });
  await until(k.waits, k.kitchen.turn, 20);
  assert.equal(readRequest(k.asked()[0] as string)?.kind, "sketches");
  k.answer("choose", "B");
  await until(() => k.ticket.closed, k.kitchen.turn, 20);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  // What GitHub does with the merged PR: the child's branch joins the epic's.
  sh(k.seed, "fetch", "-q", "origin");
  sh(k.seed, "checkout", "-q", "-B", "epic7", "origin/epic/7");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "merge", "-q", "--no-ff", "-m", "merge the choice", "origin/cook/1-github");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/epic/7");
  assert.deepEqual(sh(k.seed, "ls-tree", "--name-only", "-r", "HEAD", "docs/captures/7").trim().split("\n"), ["docs/captures/7/direction.md", "docs/captures/7/direction.png"]);
  // A sibling's cook starts from the epic's branch: both files are in its worktree.
  k.fake.add("A sibling", ["fire"], "Epic: #7");
  await until(() => k.cooks().length === 3, k.kitchen.turn, 20);
  const sibling = join(k.root, "wt", "2-github");
  assert.ok(existsSync(join(sibling, "docs/captures/7/direction.md")) && existsSync(join(sibling, "docs/captures/7/direction.png")));
  assert.ok(!existsSync(join(sibling, "docs/captures/7/sketches")));
});

test("sketches: an epic's choice ticket delivered with no direction.png goes back to a cook as try 1 (#4908, 1)", async () => {
  const k = sketchKitchen({ body: "Epic: #7", folder: "docs/captures/7", build: `echo 'B' > docs/captures/7/direction.md; git rm -rq docs/captures/7/sketches; git add -A; git -c user.email=c@k -c user.name=cook commit -qm build;` });
  await until(k.waits, k.kitchen.turn, 20);
  k.answer("choose", "B");
  await until(() => k.ticket.labels.includes("try:1"), k.kitchen.turn, 20);
  assert.match(k.ticket.comments.find((body) => body.startsWith("Sent back to a cook (try 1/3)")) ?? "", /docs\/captures\/7\/direction\.png is missing/);
  assert.equal(k.fake.prs[0]?.merged, false);
});

// The epic's own tries: one child for each, then the third parks the epic (spec 8.3).
const epicChildren = (fake: ReturnType<typeof fakeGh>, epic: number) => [...fake.issues.values()].filter((one) => one.body.startsWith(`Epic: #${epic}\n`));
// What the epic's child did: it is closed, and the epic's branch has moved on, so the head the pass judges is a new one.
function childMerged(k: { fake: ReturnType<typeof fakeGh>; seed: string; epic: number }, name: string) {
  for (const one of epicChildren(k.fake, k.epic)) one.closed = true;
  writeFileSync(join(k.seed, name), name);
  sh(k.seed, "add", name);
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", name);
  sh(k.seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${k.epic}`);
}
const REFUSES = "No.\nVERDICT: refuse — still wrong";
const tried = (ticket: FakeIssue) => ticket.comments.filter((body) => body.startsWith("The kitchen: try "));

test("three pass refusals on three heads open two children, then the epic is parked with no third (#4908, 2)", async () => {
  const k = { ...epicKitchen("auto", [], REFUSES), seed: "" };
  k.seed = join(dirname(k.fake.options.origin), "seed");
  await until(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
  assert.deepEqual(k.ticket.labels.filter((label) => label.startsWith("try:")), ["try:1"]);
  childMerged(k, "one.txt");
  await until(() => epicChildren(k.fake, k.epic).length === 2, k.kitchen.turn, 20);
  childMerged(k, "two.txt");
  await until(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(epicChildren(k.fake, k.epic).length, 2, k.lines.join("\n"));
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), k.ticket.labels.includes("in-pass"), tried(k.ticket).length], [["try:3"], false, 3]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: refused by the pass: /);
});

test("two red CIs then one refusal give the same result (#4908, 2)", async () => {
  const k = { ...epicKitchen("auto", [], REFUSES), seed: "" };
  k.seed = join(dirname(k.fake.options.origin), "seed");
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  await until(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
  childMerged(k, "one.txt");
  await until(() => epicChildren(k.fake, k.epic).length === 2, k.kitchen.turn, 20);
  childMerged(k, "two.txt");
  (k.fake.prs[0] as FakePr).checks = "SUCCESS";
  await until(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  assert.equal(epicChildren(k.fake, k.epic).length, 2, k.lines.join("\n"));
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), tried(k.ticket).length], [["try:3"], 3]);
});

test("the same head read again over turns and after a restart counts once; a conflict counts for nothing (#4908, 2)", async () => {
  const k = epicKitchen("auto", [], REFUSES);
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  // Stopped after the try is written, before the child opens: the next kitchen opens the child and counts nothing more.
  k.fake.stopAt((args) => args[0] === "issue" && args[1] === "create");
  await Promise.race([until(() => false, k.kitchen.turn, 20), k.fake.stopped]);
  const again = k.restart();
  await until(() => epicChildren(k.fake, k.epic).length === 1, again.turn, 20);
  // The child closed with no change to the branch: the same head is red again, and still counts once.
  for (const one of epicChildren(k.fake, k.epic)) one.closed = true;
  await until(() => epicChildren(k.fake, k.epic).length === 2, again.turn, 20);
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), tried(k.ticket).length], [["try:1"], 1], k.lines.join("\n"));
  // A conflict on a new head opens its child and counts nothing.
  const conflict = epicKitchen("auto", [], REFUSES);
  (conflict.fake.prs[0] as FakePr).conflicting = true;
  await until(() => epicChildren(conflict.fake, conflict.epic).length === 1, conflict.kitchen.turn, 20);
  assert.deepEqual([conflict.ticket.labels.filter((label) => label.startsWith("try:")), tried(conflict.ticket).length], [[], 0]);
});

test("an epic's final PR with no captures counts one try and opens one captures ticket; that ticket failing three times is parked itself, and no second one opens (#4908, 2)", async () => {
  const k = epicKitchen("auto", [], SOUND, "chef");
  const child = () => [...k.fake.issues.values()].find((one) => /^Captures of epic #\d+$/m.test(one.body)) as FakeIssue;
  await until(() => child()?.labels.includes("parked") === true, k.kitchen.turn, 20);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal([...k.fake.issues.values()].filter((one) => /^Captures of epic #\d+$/m.test(one.body)).length, 1, k.lines.join("\n"));
  assert.match(child().comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: .*review\.json is missing/);
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), k.ticket.labels.includes("parked"), tried(k.ticket).length], [["try:1"], false, 1]);
});

test("an epic's third try, on out-of-date or missing captures, parks it and opens no captures ticket (#4908, 2)", async () => {
  const k = epicKitchen("auto", [], SOUND, "chef");
  k.ticket.labels.push("try:2");
  await until(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  assert.deepEqual([epicChildren(k.fake, k.epic).length, k.ticket.labels.filter((label) => label.startsWith("try:")), k.ticket.labels.includes("in-pass")], [0, ["try:2", "try:3"].filter((label) => k.ticket.labels.includes(label)).slice(-1), false], k.lines.join("\n"));
});

test("an epic parked at its third try, once unparked, goes back to the pass with its tries from zero: the old try comment of its head parks it no more (#5105, 1)", async () => {
  const k = epicKitchen("auto", [], REFUSES);
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  k.ticket.labels.push("try:2");
  await until(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  assert.deepEqual([tried(k.ticket).length, epicChildren(k.fake, k.epic).length, k.ticket.labels.includes("in-pass")], [1, 0, false], k.lines.join("\n"));
  // The supervisor unparks it, and no one changes another label.
  const issues = new Map([[k.epic, { number: k.epic, title: k.ticket.title, labels: [...k.ticket.labels], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ unpark: k.epic }], { act: gestures(k.fake.gh, "o/r"), issues, log: () => {}, who: "supervisor" });
  await until(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
  // Its red CI on the same head is try 1 again: one child opens, and it is not parked.
  const heads = tried(k.ticket).map((body) => /at ([0-9a-f]+):/.exec(body)?.[1]);
  assert.deepEqual([heads.length, heads[0] === heads[1], tried(k.ticket)[1]?.startsWith("The kitchen: try 1/3 ")], [2, true, true], k.ticket.comments.join("\n---\n"));
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), k.ticket.labels.includes("in-pass"), k.ticket.labels.includes("parked")], [["try:1"], true, false]);
  assert.equal(k.ticket.comments.filter((body) => body.startsWith("The kitchen: this epic is unparked")).length, 1);
  // A restart reads the same comments and counts nothing more.
  const again = k.restart();
  for (let i = 0; i < 3; i++) await again.turn();
  assert.deepEqual([tried(k.ticket).length, k.ticket.labels.includes("parked"), epicChildren(k.fake, k.epic).length], [2, false, 1]);
});

test("a red CI after the chef's merge answer on an epic, with no design review, opens one child as main does, at no try (#5105, 2)", async () => {
  const k = epicKitchen("chef", [], SOUND);
  k.ticket.labels.push("try:2");
  await until(() => k.ticket.labels.includes("parked:chef"), k.kitchen.turn, 20);
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  k.ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  k.ticket.labels = k.ticket.labels.filter((label) => label !== "parked:chef");
  await until(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  assert.equal(k.fake.prs[0]?.merged, false);
  assert.match(epicChildren(k.fake, k.epic)[0]?.body ?? "", /the CI is red/);
  assert.deepEqual([epicChildren(k.fake, k.epic).length, tried(k.ticket).length, k.ticket.labels.filter((label) => /^try:|^approved$|^parked/.test(label)), k.ticket.labels.includes("in-pass")], [1, 0, ["try:2"], true], k.lines.join("\n"));
});
