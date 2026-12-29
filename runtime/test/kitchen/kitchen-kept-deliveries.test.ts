// The kitchen with no CI and a failed push: a delivery kept and published again (split from kitchen-design-review.test.ts, #6302).
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";

const MINUTE = 60_000;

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
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1", "HEAD:refs/heads/cook/2");
  fake.prs.push({ number: 100, head: "cook/1", checks: "SUCCESS", merged: false, noCi: true }, { number: 101, head: "cook/2", checks: "SUCCESS", merged: false, noCi: true });
  let kitchen = noCiKitchen(fake, root, clone, agent, clock);
  await kitchen.turn();
  clock.t += 11 * MINUTE;
  for (let i = 0; i < 2; i++) await kitchen.turn();
  kitchen = noCiKitchen(fake, root, clone, agent, clock);
  for (let i = 0; i < 2; i++) await kitchen.turn();
  // Later, still short of the 30 minutes after which a restarted PR with no run parks its ticket (#5826).
  clock.t += 25 * MINUTE;
  kitchen = noCiKitchen(fake, root, clone, agent, clock);
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 1);
  assert.deepEqual(noCiIssues(fake)[0]?.labels, ["parked:chef"]);
  assert.equal(fake.prs.some((p) => p.merged), false);
  assert.deepEqual(fake.issues.get(first)?.labels, ["fire", "in-pass"]);
  assert.equal(fake.issues.get(first)?.closed, false);
  fake.prs[0]!.noCi = false;
  await turnsUntil(() => fake.prs[0]?.merged === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true);
  assert.equal(fake.prs[1]?.merged, false);
});

test("an old PR whose new head has no check yet opens no issue for ten minutes from when its head was first seen, even after a restart (#4981)", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const clock = { t: Date.parse("2026-11-30T10:00:00Z") };
  fake.add("One", ["fire", "in-pass"]);
  fake.prs.push({ number: 100, head: "cook/1", checks: "SUCCESS", merged: false, noCi: true });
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
  fake.prs.push({ number: 100, head: "cook/1", checks: "SUCCESS", merged: false, noCi: true, conflicting: true });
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
  for (const n of [4951, 4952, 4953, 4954, 4955, 4956]) fake.prs.push({ number: n, head: `cook/${n - 49}`, checks: "SUCCESS", merged: false, running: n !== 4956 });
  const kitchen = noCiKitchen(fake, root, clone, agent, clock, lines);
  await kitchen.turn();
  clock.t += 10_000;
  Object.assign(fake.prs[5]!, { sha: "redelivered", noCi: true });
  await kitchen.turn();
  clock.t += 11 * MINUTE;
  await kitchen.turn();
  await kitchen.turn();
  assert.equal(noCiIssues(fake).length, 0);
  assert.deepEqual(lines.filter((line) => line.startsWith("PR #4956 has no check")), ["PR #4956 has no check ten minutes after its head was pushed, but PR #4951 had one: the project has a CI, the chef is not asked"]);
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
  await turnsUntil(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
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

test("a reopened ticket whose delivery waits to be published is not closed for its old merged PR (#6088)", async () => {
  const k = keptKitchen();
  k.fake.prs.push({ number: 50, head: "cook/1", checks: "SUCCESS", merged: true, base: "main", body: "an earlier delivery, no keyword" });
  sh(k.clone, "remote", "set-url", "--push", "origin", join(k.root, "unreachable.git"));
  const kitchen = k.restart();
  await turnsUntil(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  await kitchen.turn();
  assert.equal(k.ticket.closed, false, k.lines.join("\n"));
  assert.ok(k.ticket.labels.includes("taken"), k.ticket.labels.join(","));
});

test("a push that worked and a pull request that failed: the retry only opens the pull request (#4880, 2)", async () => {
  const k = keptKitchen();
  k.fake.options.failCreates = 1;
  const kitchen = k.restart();
  await turnsUntil(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
  assert.equal(k.fake.prs.length, 0);
  assert.equal(k.pushes(), 1);
  await kitchen.turn();
  assert.equal(k.fake.prs.length, 1, k.lines.join("\n"));
  assert.equal(k.pushes(), 1, "the branch is not pushed again");
  assert.ok(sh(k.clone, "ls-remote", "origin", "refs/heads/cook/1").startsWith(sh(k.clone, "rev-parse", "refs/brigade/tickets/1").trim()));
  assert.ok(k.ticket.labels.includes("in-pass"), k.ticket.labels.join(","));
  assert.equal(k.cooks(), 1);
});

test("a pull request opened although `gh pr create` failed is the one the retry uses: never a second one (#4880, 2)", async () => {
  const k = keptKitchen();
  k.fake.options.createdThenFails = 1;
  const kitchen = k.restart();
  await turnsUntil(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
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
  await turnsUntil(() => k.ticket.labels.includes("parked"), kitchen.turn, 20);
  const sentBack = k.ticket.comments.filter((comment) => comment.startsWith("Sent back to a cook: its delivery could not be pushed, and only a cook can change that"));
  assert.equal(sentBack.length, 2, k.ticket.comments.join("\n"));
  assert.match(sentBack[0] ?? "", /\(attempt 1\/3\): git push: .*secret\.txt may not be pushed[\s\S]*pre-receive hook declined/);
  assert.match(sentBack[1] ?? "", /\(attempt 2\/3\)/);
  assert.equal(readFileSync(join(k.root, "state", "sent-back.jsonl"), "utf8").trim().split("\n").length, sentBack.length);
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
  await turnsUntil(() => k.lines.some((line) => line.includes("not published")), kitchen.turn, 20);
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
  await turnsUntil(() => k.lines.includes("#1 delivered"), kitchen.turn, 20);
  k.fake.options.failCreates = 1;
  await turnsUntil(() => k.lines.filter((line) => line === "#1 delivered").length === 2, kitchen.turn, 20);
  assert.equal(k.lines.filter((line) => line === "#1 delivered").length, 2, k.lines.join("\n"));
  assert.equal(k.cooks(), 2, "the pass refused the first delivery: one more cook, which commits nothing new");
  assert.ok(!k.ticket.labels.includes("parked"), k.ticket.labels.join(","));
  assert.equal(k.fake.prs.length, 1);
});

