// The kitchen with no CI, a failed push, and the design review (split from kitchen.test.ts, #5168).
import { reviewsOfOldKeys } from "../../src/shared/design/review-file.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { gestures } from "../../src/kitchen/github.ts";
import { fakeGh, origin, sh, turnsUntil, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";
import { applyAgentActions } from "../../src/kitchen/agents.ts";
import { answerBody, readRequest, type ReviewRequest } from "../../src/shared/design/review-file.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { epicKitchen, SOUND, designKitchen, proofTools, PNG_HEADER } from "../support/kitchen-scenes.ts";
import type { ProofRun } from "../../src/design/proof.ts";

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
  sh(seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github", "HEAD:refs/heads/cook/2-github");
  fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, noCi: true }, { number: 101, head: "cook/2-github", checks: "SUCCESS", merged: false, noCi: true });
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
  k.fake.prs.push({ number: 50, head: "cook/1-github", checks: "SUCCESS", merged: true, base: "main", body: "an earlier delivery, no keyword" });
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
  assert.ok(sh(k.clone, "ls-remote", "origin", "refs/heads/cook/1-github").startsWith(sh(k.clone, "rev-parse", "refs/brigade/tickets/1").trim()));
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


test("in `chef`, a lone ticket with a covered file gets a proof made by the pass with the review's tool: the pass is told, the chef is asked, and the cook committed none (#4906, #4907, #5981)", async () => {
  const k = designKitchen({ design: "chef" });
  await turnsUntil(() => k.ticket.labels.includes("parked:chef"), k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, false, k.lines.join("\n"));
  const pass = k.inputs.find((one) => one.kind === "pass")?.input ?? "";
  assert.match(pass, /# Les captures de cette livraison[^\n]*\n\nLa cuisine a fait elle-même la preuve de docs\/captures\/1\/ avec l'outil de la review, sur la base et sur cette livraison \(1 écran/);
  assert.match(pass, /ouvre \*\*chaque\*\* image/);
  // The cook delivered no capture: the proof is a commit of the kitchen's own, `refs/brigade/proof/1`, made at the judged head.
  const origin = join(k.root, "origin.git"), judged = sh(origin, "rev-parse", "refs/heads/cook/1-github").trim();
  assert.equal(sh(origin, "ls-tree", "-r", "--name-only", "refs/heads/cook/1-github", "docs/captures").trim(), "");
  assert.deepEqual(sh(origin, "ls-tree", "-r", "--name-only", "refs/brigade/proof/1").trim().split("\n"), ["docs/captures/1/feature-after.png", "docs/captures/1/feature-before.png", "docs/captures/1/review.json"]);
  assert.equal(JSON.parse(sh(origin, "show", "refs/brigade/proof/1:docs/captures/1/review.json")).source, judged);
});

test("in `chef`, with no station that has the tool's capability, the pass says so on the ticket, naming it, once, and is launched without screens: the chef checks on screen, no cook gets it back (#5981, #6114)", async () => {
  const k = designKitchen({ design: "chef", capabilities: [] });
  await turnsUntil(() => k.ticket.comments.some((body) => /navigateur-headless/.test(body)), k.kitchen.turn);
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.equal(k.ticket.comments.filter((body) => /^The pass cannot make the proof/.test(body)).length, 1, k.ticket.comments.join("\n---\n"));
  assert.match(k.ticket.comments.find((body) => /navigateur-headless/.test(body)) ?? "", /The pass cannot make the proof of this delivery with the tool “capture”: The tool “capture” needs the capability navigateur-headless, which station “station-1” does not provide\./);
  assert.equal(k.passes() > 0 || k.inputs.some((one) => one.kind === "pass"), true, k.lines.join("\n"));
  assert.equal(k.fake.prs[0]?.merged, false);
  const asked = designRequests(k.ticket)[0] as string | undefined;
  if (asked !== undefined) assert.doesNotMatch(asked, /no display here could render/);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), []);
  assert.equal(k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)), false);
});

test("in `chef`, a proof tool that fails on the base is repaired on the rail: the ticket says why once, names its repair, and is not held for it: the pass is launched through the whole kitchen turn and the chef sees an unseen proof, no cook gets it back (#6116, #6127, #6128, #6166)", async () => {
  const k = designKitchen({ design: "chef", failing: true });
  // The repair's labels as it is opened: later turns may cook, deliver and park it for the chef like any ticket (its own screens), which says nothing of how it was put on the rail.
  let opened: string[] | undefined;
  const watch = async () => { await k.kitchen.turn(); opened ??= [...k.fake.issues.values()].find((one) => one.labels.includes("proof-repair"))?.labels.slice(); };
  await turnsUntil(() => k.ticket.labels.includes("parked:chef"), watch);
  for (let i = 0; i < 3; i++) await watch();
  assert.ok(k.passes() >= 1, "a pass was launched for the green, conflict-free delivery");
  const repair = [...k.fake.issues.values()].find((one) => one.labels.includes("proof-repair"));
  assert.ok(repair !== undefined, k.lines.join("\n"));
  assert.deepEqual((opened ?? []).filter((label) => ["fire", "prio:0", "parked:chef"].includes(label)), ["fire", "prio:0"], "on the rail, never parked for the chef");
  assert.deepEqual(k.ticket.blockedBy ?? [], [], "nothing holds the delivery for its repair");
  assert.equal(k.ticket.comments.filter((body) => /^The proof tool “capture” fails on the base.*Godot not found/s.test(body)).length, 1, k.ticket.comments.join("\n---\n"));
  assert.match(k.ticket.comments.find((body) => /fails on the base/.test(body)) ?? "", new RegExp(`#${repair.number} repairs it, on the rail, and this delivery is not held for it`));
  assert.equal(k.ticket.labels.includes("parked:chef"), true, "the chef judges it, the proof being unseen");
  assert.equal(k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)), false);
});

test("a proof that throws at every turn (the repair of the tool cannot be opened) holds no pass: the pass is launched within two turns, its proof unseen (#6173, regression of #6166)", async () => {
  const k = designKitchen({ design: "chef", failing: true });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (args[0] === "issue" && args[1] === "create") throw new Error("gh issue create: HTTP 422: Validation Failed"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 2; i++) await kitchen.turn();
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited past two turns with no pass\n${k.lines.join("\n")}`);
});

test("a proof that fails on a passing GitHub error at every retry holds no pass for ever: the pass is launched at the third try, its proof unseen (#6175, regression of #6173)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", failing: true, now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (args[0] === "issue" && args[1] === "create") throw new Error("gh issue create: HTTP 502: Bad Gateway"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 4; i++) { clock.t += 6 * 60_000; await kitchen.turn(); }
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited 24 minutes with no pass\n${k.lines.join("\n")}`);
});

test("a proof that cannot be read at every retry holds no pass for ever: the pass is launched at the first try, its proof unseen (#6179, regression of #6175)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", body: "Epic: #7", now: () => clock.t });
  const gh = k.fake.gh;
  let broken = false;
  k.fake.gh = async (args, input) => { if (broken && args[0] === "api" && args.at(-1)?.includes("/comments") && (broken = false, true)) throw new Error("gh api: HTTP 422: Validation Failed"); const done = await gh(args, input); if (args[0] === "issue" && args[1] === "edit" && args.includes("in-pass")) broken = true; return done; };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 4; i++) { clock.t += 6 * 60_000; broken = true; await kitchen.turn(); }
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited 24 minutes with no pass\n${k.lines.join("\n")}`);
});

test("a review that fails on an ordinary error at every retry holds no pass for ever: after three turns its ticket goes back to a cook with a try (#6180, regression of #6175)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (k.fake.prs.length > 0 && args[0] === "pr" && args[1] === "view") throw new Error("gh pr view: boom"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.fake.prs.length > 0, kitchen.turn);
  for (let i = 0; i < 6; i++) { clock.t += 6 * MINUTE; await kitchen.turn(); }
  assert.ok(k.passes() >= 1 || k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)) || !k.ticket.labels.includes("in-pass"), `the green delivery stayed in-pass with no pass after 24 minutes\n${k.lines.join("\n")}`);
});

test("a review that fails on a passing GitHub error at every retry holds no pass for ever: after six turns its green, conflict-free ticket goes back to a cook, with no try (#6183, regression of #6180)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (k.fake.prs.length > 0 && args[0] === "pr" && args[1] === "view") throw new Error("gh pr view: HTTP 502: Bad Gateway"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.fake.prs.length > 0, kitchen.turn);
  for (let i = 0; i < 10; i++) { clock.t += 6 * MINUTE; await kitchen.turn(); }
  assert.ok(k.passes() >= 1 || k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)) || !k.ticket.labels.includes("in-pass"), `the green delivery stayed in-pass with no pass after an hour\n${k.lines.join("\n")}`);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), []);
});

test("an in-pass ticket that also carries parked:chef (the supervisor's blocked gesture) still gets its pass once its PR is green and conflict-free (#6185, regression of #6183)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { const done = await gh(args, input); if (args[0] === "issue" && args[1] === "edit" && args.includes("in-pass") && !k.ticket.labels.includes("parked:chef")) k.ticket.labels.push("parked:chef"); return done; };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 4; i++) { clock.t += 6 * MINUTE; await kitchen.turn(); }
  assert.ok(k.ticket.labels.includes("parked:chef"));
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited 24 minutes with no pass\n${k.lines.join("\n")}`);
});

test("what the pass judged is the pushed commit: a commit made in its own folder (not possible in the enclosure) moves nothing, the chef is asked about the pushed head (#4906, #5219)", async () => {
  const k = designKitchen({ design: "chef", pass: `echo sneaky >> feature.txt; git -c user.email=p@k -c user.name=pass commit -qam sneaky;` });
  await turnsUntil(() => k.ticket.labels.includes("parked:chef"), k.kitchen.turn);
  const pushed = sh(join(k.root, "origin.git"), "rev-parse", "refs/heads/cook/1-github").trim();
  assert.ok(k.ticket.comments.some((c) => c.includes(`head=${pushed} `)), k.ticket.comments.join("\n"));
  assert.equal(existsSync(join(k.root, "wt", "review-1-github")), false, "the review folder is removed once the review ended");
});

test("an ordinary child of an epic is judged without captures, whatever its body says: no ticket takes an epic's captures any more (#4906, #5982)", async () => {
  const child = designKitchen({ design: "chef", body: "Epic: #7" });
  await turnsUntil(() => child.ticket.closed, child.kitchen.turn);
  assert.equal(child.fake.prs[0]?.merged, true, child.lines.join("\n"));
  assert.match(child.inputs.find((one) => one.kind === "pass")?.input ?? "", /# Les captures de cette livraison[^\n]*\n\nLa cuisine n'a fait aucune preuve[^\n]*ne refuse jamais[^\n]*parce que cette preuve manque/);
  const old = designKitchen({ design: "chef", body: "Epic: #7\n\nCaptures of epic #7" });
  await turnsUntil(() => old.ticket.closed, old.kitchen.turn);
  assert.equal(old.fake.prs[0]?.merged, true, old.lines.join("\n"));
  assert.equal(old.passes(), 1);
});

test("an epic's final PR gets the pass's proof too, asked of its judge once across turns and a restart, and merges on the judge's `merge`: no captures ticket, no try (#4906, #5982, #5981)", async () => {
  const { fake, epic, ticket, restart, lines } = epicKitchen("auto", [], SOUND, "chef");
  let kitchen = restart();
  await kitchen.turn();
  await kitchen.turn();
  kitchen = restart();
  await turnsUntil(() => waitsForChef(ticket), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual([...fake.issues.values()].filter((one) => one.number !== epic), [], "no child of any kind");
  assert.equal(designRequests(ticket).length, 1, ticket.comments.join("\n---\n"));
  assert.match(designRequests(ticket)[0] as string, /^The pass approves PR #50, but it changes 1 screen: it waits for the chef\.\n\n<!-- brigade:review-request judge=chef pr=50 head=[0-9a-f]{40} images=[0-9a-f]{64} change=none -->$/);
  assert.deepEqual(ticket.labels.filter((label) => /^try:/.test(label)), []);
  assert.equal(fake.prs[0]?.merged, false);
  chefAnswers(ticket, "approve");
  await turnsUntil(() => fake.prs[0]?.merged === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("a cook's sketches wait while kitchen.json cannot be read: no delivery, no try, said once; once it is read, they go to the chef (#5107, 3)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const issue = fake.add("Choose the layout", ["fire"]);
  writeFileSync(join(root, "sketches.json"), JSON.stringify({ question: "Which layout?", sketches: [{ letter: "A", name: "Rows", image: "a.png", reason: "Plain.", recommended: false }, { letter: "B", name: "Cards", image: "b.png", reason: "Roomy.", recommended: true }] }));
  writeFileSync(join(root, "sketch.png"), Buffer.from("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01image", "latin1"));
  const from = root.replaceAll("\\", "/"), folder = "docs/captures/1/sketches", cook = join(root, "sketching-cook.sh");
  writeFileSync(cook, `#!/bin/sh\ncat >/dev/null\nmkdir -p ${folder}\ncp "${from}/sketches.json" ${folder}/\nfor f in a b; do cp "${from}/sketch.png" ${folder}/$f.png; done\ngit add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches\nprintf '%s\\n' '{"type":"result","result":"Two sketches are committed.\\nSKETCHES: Which layout?"}'\n`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let readable = false;
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: cook, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => (readable ? { reviews: reviewsOfOldKeys({ design: "chef" }) } : null), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await turnsUntil(() => lines.some((line) => line.includes("sketches wait")), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 sketches wait: kitchen.json cannot be read"]);
  assert.equal(fake.prs.length, 0);
  assert.deepEqual(ticket.labels.filter((label) => /^try:|^parked/.test(label)), []);
  assert.ok(ticket.labels.includes("taken"), ticket.labels.join(","));
  readable = true;
  await turnsUntil(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.equal(fake.prs.length, 0, lines.join("\n"));
  assert.ok(ticket.comments.some((body) => body.startsWith("Parked for the chef: choose a direction. Which layout?")), ticket.comments.join("\n"));
  assert.deepEqual(ticket.labels.filter((label) => /^try:/.test(label)), []);
});

test("in `auto`, the same deliveries are judged as before: no captures asked, no design text in a prompt (#4906)", async () => {
  const k = designKitchen({ design: "auto" });
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  for (const one of k.inputs) assert.ok(!/captures/i.test(one.input), `${one.kind} prompt`);
  const epic = epicKitchen("auto", [], SOUND);
  await turnsUntil(() => epic.ticket.closed, epic.kitchen.turn);
  assert.equal(epic.fake.prs[0]?.merged, true, epic.lines.join("\n"));
});

// The design review's request, approval and send-back (#4907).
const OPENING = "The pass approves PR #";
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
const reviewed = (extra: Parameters<typeof designKitchen>[0] extends infer O ? Partial<O> : never = {}) => designKitchen({ design: "chef", risk: ["protected/"], cook: PROTECTED, ...extra });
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
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  assert.equal(designRequests(k.ticket).length, 1, k.ticket.comments.join("\n---\n"));
  const text = designRequests(k.ticket)[0] as string;
  assert.match(text, /^The pass approves PR #100, but it changes 1 screen, and it touches a risk zone \(protected\/a\.txt\): it waits for the chef\.\n\n<!-- brigade:review-request judge=chef pr=100 head=[0-9a-f]{40} images=[0-9a-f]{64} change=[0-9a-f]+ -->$/);
  // `merge` and a request that starts with merge do not approve it.
  k.ticket.comments.push("merge", "Merge the two buttons", "<!-- brigade:reponse gesture=merge -->\nmerge");
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(mergedAt(k), false);
  chefAnswers(k.ticket, "approve");
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  assert.equal(k.passes(), 1);
  assert.equal(designRequests(k.ticket).length, 1);
});

test("approved, then a clean update from the base: the pass judges the new commit and it merges without asking again (#4907, #5124)", async () => {
  const k = reviewed();
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  chefAnswers(k.ticket, "approve");
  writeFileSync(join(k.seed, "NEWS"), "main moved");
  sh(k.seed, "add", "NEWS");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "main moves");
  sh(k.seed, "push", "-q", "origin", "HEAD:main");
  sh(k.seed, "fetch", "-q", "origin");
  sh(k.seed, "checkout", "-q", "-B", "updated", "origin/cook/1-github");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "merge", "-q", "--no-edit", "origin/main");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  // The branch moved: the pass judges the new commit (#5124), and the same images need no new question.
  assert.equal(k.passes(), 2);
  assert.equal(designRequests(k.ticket).length, 1);
});

for (const [what, files] of [
  ["a changed screen", { "feature.txt": "another screen" }],
  ["a new protected file", { "protected/b.txt": "two" }],
  ["a change inside a protected file already listed", { "protected/a.txt": "changed" }],
] as const) {
  test(`approved, then ${what}: nothing merges, the pass judges it, and the chef is asked again (#4907)`, async () => {
    const k = reviewed();
    await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
    chefAnswers(k.ticket, "approve");
    moveBranch(k, files);
    await turnsUntil(() => designRequests(k.ticket).length === 2 && waitsForChef(k.ticket), k.kitchen.turn);
    assert.equal(mergedAt(k), false, k.lines.join("\n"));
    assert.equal(k.passes(), 2);
    assert.notEqual(designRequests(k.ticket)[0]?.split("\n").at(-1), designRequests(k.ticket)[1]?.split("\n").at(-1));
    chefAnswers(k.ticket, "approve");
    await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
    assert.equal(mergedAt(k), true, k.lines.join("\n"));
  });
}

test("approved while the CI runs: it waits, then merges once the CI is green; red, a cook gets the failure (#4907)", async () => {
  const k = reviewed();
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  (k.fake.prs[0] as FakePr).running = true;
  chefAnswers(k.ticket, "approve");
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(mergedAt(k), false);
  (k.fake.prs[0] as FakePr).running = false;
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  const red = reviewed();
  await turnsUntil(() => waitsForChef(red.ticket), red.kitchen.turn);
  (red.fake.prs[0] as FakePr).checks = "FAILURE";
  chefAnswers(red.ticket, "approve");
  await turnsUntil(() => red.ticket.labels.includes("try:1"), red.kitchen.turn);
  assert.equal(mergedAt(red), false);
  assert.ok(red.ticket.comments.some((one) => /^Sent back to a cook \(try 1\/3\): the CI is red/.test(one)), red.ticket.comments.join("\n---\n"));
});

test("a send-back on a lone ticket merges nothing, gives the cook the chef's exact words and keeps the try label; a new version can be asked again (#4907)", async () => {
  const k = reviewed({ labels: ["fire", "try:1"] });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  chefAnswers(k.ticket, "send-back", "Merge the two buttons");
  await turnsUntil(() => k.inputs.filter((one) => one.kind === "cook").length === 2, k.kitchen.turn);
  assert.equal(mergedAt(k), false);
  assert.match(k.inputs.filter((one) => one.kind === "cook")[1]?.input ?? "", /Merge the two buttons/);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), ["try:1"]);
  assert.equal(k.ticket.comments.filter((one) => one.startsWith("The kitchen: the chef asked for a change")).length, 1);
  // The cook's new version has the same images and the same protected files: the pass approves it, and the chef is asked again.
  await turnsUntil(() => designRequests(k.ticket).length === 2 && waitsForChef(k.ticket), k.kitchen.turn);
  assert.equal(mergedAt(k), false);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), ["try:1"]);
});

test("a send-back on an epic opens exactly one child with the chef's words, after two turns and a restart (#4907)", async () => {
  const { fake, epic, ticket, kitchen, restart, lines } = epicKitchen("auto", ["feature"], SOUND, "chef");
  await turnsUntil(() => waitsForChef(ticket), kitchen.turn);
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
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  chefAnswers(k.ticket, "send-back", "Merge the two buttons");
  const forget = () => { k.ticket.comments = k.ticket.comments.filter((one) => !one.startsWith("The kitchen: the chef asked for a change")); };
  await turnsUntil(() => k.inputs.filter((one) => one.kind === "cook").length === 2, async () => { await k.kitchen.turn(); forget(); });
  await turnsUntil(() => designRequests(k.ticket).length === 2 && waitsForChef(k.ticket), async () => { await k.kitchen.turn(); forget(); });
  assert.equal(designRequests(k.ticket).length, 2, k.lines.join("\n"));
  assert.equal(mergedAt(k), false, k.lines.join("\n"));
});

test("a sent-back epic, approved again by the pass with the same images and files, gets a second request (#4907)", async () => {
  const { fake, epic, ticket, kitchen, lines } = epicKitchen("auto", ["feature"], SOUND, "chef");
  await turnsUntil(() => waitsForChef(ticket), kitchen.turn);
  chefAnswers(ticket, "send-back", "Merge the two buttons");
  await turnsUntil(() => [...fake.issues.values()].some((one) => one.body.startsWith(`Epic: #${epic}\n`)), kitchen.turn);
  for (const one of fake.issues.values()) if (one.body.startsWith(`Epic: #${epic}\n`)) one.closed = true;
  await turnsUntil(() => designRequests(ticket).length === 2 && waitsForChef(ticket), kitchen.turn);
  assert.equal(designRequests(ticket).length, 2, lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false, lines.join("\n"));
});

test("an epic with release: chef gets one request covering its screens, its protected files and the release (#4907)", async () => {
  const { fake, ticket, kitchen, lines } = epicKitchen("chef", ["feature"], SOUND, "chef");
  await turnsUntil(() => waitsForChef(ticket), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.equal(designRequests(ticket).length, 1, lines.join("\n"));
  assert.match(designRequests(ticket)[0] as string, /^The pass approves PR #50, but it changes 1 screen, and it touches a risk zone \(feature\.txt\), and this project's release is the chef's: it waits for the chef\./);
  chefAnswers(ticket, "approve");
  await turnsUntil(() => fake.prs[0]?.merged === true, kitchen.turn);
  assert.equal(fake.prs[0]?.merged, true, lines.join("\n"));
});

test("`no-change`, accepted by the pass, with no other reason: it merges and the chef is not asked (#4907)", async () => {
  const k = designKitchen({ design: "chef", noChange: true });
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
  assert.equal(designRequests(k.ticket).length, 0);
});

test("a proof with no display to render is not a `no-change`: it parks for the chef's design review, with its reason, and is not merged", async () => {
  const k = designKitchen({ design: "chef", noDisplay: true });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(mergedAt(k), false, k.lines.join("\n"));
  assert.equal(designRequests(k.ticket).length, 1);
  assert.match(designRequests(k.ticket)[0] as string, /it changes screens no display here could render: .*no GPU here/);
  assert.match(k.inputs.filter((one) => one.kind === "pass")[0]?.input ?? "", /Aucun écran n.a pu être rendu.*no GPU here|no GPU here.*Aucun écran n.a pu être rendu/);
});

// A proof tool whose behaviour a test changes between turns: `old` draws what a tool failing on the base gave the chef before #6116 (its
// reason, word for word), `draws` the screen of `feature.txt`, `base-fails` fails on the base only, `no-display` really has no display.
function switchedTool(mode: { now: "old" | "draws" | "base-fails" | "no-display" }) {
  const runs: string[] = [];
  const proof: ProofRun = async (folder) => {
    const out = join(folder, ".brigade-proof"), base = basename(folder).startsWith("base-");
    runs.push(`${mode.now}:${base ? "base" : "head"}`);
    mkdirSync(out, { recursive: true });
    if (mode.now === "old") return writeFileSync(join(out, "no-display.txt"), "the proof tool failed on the base: it exited with 1: Godot not found"), null;
    if (mode.now === "no-display") return writeFileSync(join(out, "no-display.txt"), "no GPU here"), null;
    if (mode.now === "base-fails" && base) return "it exited with 1: Godot not found";
    const file = join(folder, "feature.txt");
    writeFileSync(join(out, "feature.png"), Buffer.concat([PNG_HEADER, existsSync(file) ? readFileSync(file) : Buffer.alloc(0)]));
    return null;
  };
  return { proof, runs };
}
const reviewOf = (k: { root: string }) => JSON.parse(sh(join(k.root, "origin.git"), "show", "refs/brigade/proof/1:docs/captures/1/review.json"));

test("a card the chef got without screens because the proof tool failed on the base goes back to the pass with no gesture: its proof is made again, the chef is asked again with the before and after images, and nothing merges (#6126)", async () => {
  const mode = { now: "old" as "old" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  // The tool is repaired once the pass judges the delivery without screens: the card reaches the chef as it did before #6116.
  await turnsUntil(() => k.passes() === 1, k.kitchen.turn);
  mode.now = "draws";
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(designRequests(k.ticket).length, 2, k.ticket.comments.join("\n---\n"));
  assert.match(designRequests(k.ticket)[0] as string, /no display here could render: No display to render this delivery.*the proof tool failed on the base: it exited with 1: Godot not found/);
  assert.match(designRequests(k.ticket)[1] as string, /^The pass approves PR #100, but it changes 1 screen: it waits for the chef\./);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
  const review = reviewOf(k);
  assert.deepEqual(review.screens.map((one: { before: string; after: string }) => [one.before, one.after]), [["feature-before.png", "feature-after.png"]]);
  assert.equal(review.reason, undefined);
  assert.ok(waitsForChef(k.ticket) && !mergedAt(k), k.lines.join("\n"));
  assert.equal(k.passes(), 2, "the pass judges it again, with its screens");
  assert.deepEqual(tool.runs.filter((run) => run.startsWith("draws")), ["draws:base", "draws:head"], "made again once");
  // Approved on the new request, it merges.
  chefAnswers(k.ticket, "approve");
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
});

test("a card the chef got without screens in today's words (the proof was not made, the tool fails on the base) goes back to the pass once the tool works again, and comes back with its screens (#6227)", async () => {
  const mode = { now: "old" as "old" | "base-fails" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => k.passes() === 1, k.kitchen.turn);
  mode.now = "base-fails";
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(designRequests(k.ticket).length, 2, "a tool still failing on the same base is not tried every turn");
  assert.equal(reviewOf(k).screens.length, 0);
  assert.match(reviewOf(k).reason, /^The proof was not made, .*the proof tool “capture” fails on the base: /);
  // The repair is merged: the base moves, and the tool works.
  const origin = join(k.root, "origin.git"), tip = sh(origin, "rev-parse", "refs/heads/main").trim();
  sh(origin, "update-ref", "refs/heads/main", sh(origin, "-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", `${tip}^{tree}`, "-p", tip, "-m", "repair").trim());
  mode.now = "draws";
  await turnsUntil(() => designRequests(k.ticket).length === 3, k.kitchen.turn);
  assert.deepEqual(reviewOf(k).screens.map((one: { before: string; after: string }) => [one.before, one.after]), [["feature-before.png", "feature-after.png"]]);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
});

test("a card whose proof still cannot be made is asked again of the chef, saying the proof was not made and why, never «no display»; its tool is repaired on the rail and it is tried once (#6126, #6127, #6166)", async () => {
  const mode = { now: "old" as "old" | "base-fails" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => k.passes() === 1, k.kitchen.turn);
  mode.now = "base-fails";
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  const repair = [...k.fake.issues.values()].find((one) => one.labels.includes("proof-repair"));
  assert.ok(repair !== undefined, k.lines.join("\n"));
  assert.deepEqual(k.ticket.blockedBy ?? [], [], "nothing holds the delivery for its repair");
  const why = k.ticket.comments.filter((body) => /^The proof tool “capture” fails on the base, so the pass cannot make the proof of this delivery: it exited with 1: Godot not found/.test(body));
  assert.equal(why.length, 1, k.ticket.comments.join("\n---\n"));
  assert.doesNotMatch(why[0] as string, /no display/i);
  assert.equal(designRequests(k.ticket).length, 2, k.ticket.comments.join("\n---\n"));
  const again = designRequests(k.ticket)[1] as string;
  assert.match(again, /The proof was not made, so no screenshot was taken; the chef checks it on screen: the proof tool “capture” fails on the base: its screens wait for #\d+: it exited with 1: Godot not found/);
  assert.doesNotMatch(again, /no display/i);
  assert.ok(waitsForChef(k.ticket), "the chef judges it, the proof being unseen");
  // The repair (#2) has a pass of its own, which runs the same tool: only the card's own going back is counted.
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 1, "tried once");
  assert.ok(!mergedAt(k));
  assert.equal(k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)), false);
});

test("a card whose tool really wrote no-display.txt is left as it is: its proof is not made again, the chef is not asked again (#6126)", async () => {
  const tool = switchedTool({ now: "no-display" });
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  const runs = tool.runs.length, review = reviewOf(k);
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.equal(tool.runs.length, runs);
  assert.deepEqual(reviewOf(k), review);
  assert.equal(designRequests(k.ticket).length, 1);
  assert.match(designRequests(k.ticket)[0] as string, /no display here could render: .*no GPU here/);
});

test("a card the chef got without screens because the box had no display is made again, with its screens, once the kitchen restarts on a box that draws, with no gesture (#6250)", async () => {
  const mode = { now: "no-display" as "no-display" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(designRequests(k.ticket).length, 1);
  mode.now = "draws";
  const again = k.restart();
  await turnsUntil(() => designRequests(k.ticket).length === 2, again.turn);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
  assert.equal(reviewOf(k).screens.length, 1);
  for (let i = 0; i < 3; i++) await again.turn();
  assert.equal(designRequests(k.ticket).length, 2);
  assert.ok(waitsForChef(k.ticket) && !mergedAt(k));
});

test("a card without screens whose branch takes a commit that changes docs/captures/<n>/ is made again once, with no gesture; a box that still cannot draw does not loop (#6250)", async () => {
  const mode = { now: "no-display" as "no-display" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  const runs = tool.runs.length;
  moveBranch(k, { "docs/captures/1/review.json": "{}" });
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.ok(tool.runs.length > runs, k.lines.join("\n"));
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 1, "tried once for that head");
  mode.now = "draws";
  moveBranch(k, { "docs/captures/1/other.txt": "x" });
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
});

test("a card that says images=none with no proof ref at all (the box never drew) goes back to the pass once when the kitchen restarts on a box that draws, with no gesture (#6254)", async () => {
  const mode = { now: "no-display" as "no-display" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  assert.match(designRequests(k.ticket)[0] as string, /no display here could render/, "the card says why it has no image");
  for (const repo of [join(k.root, "origin.git"), k.clone]) sh(repo, "update-ref", "-d", "refs/brigade/proof/1");
  mode.now = "draws";
  const again = k.restart();
  await turnsUntil(() => designRequests(k.ticket).length === 2, again.turn);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
  for (let i = 0; i < 3; i++) await again.turn();
  assert.equal(designRequests(k.ticket).length, 2);
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 1, "once");
});

test("a risk-zone card that says images=none (proof: null) stays parked:chef when the kitchen restarts: only a review with a proof tool takes it back (#6254)", async () => {
  const k = designKitchen({ design: "auto", risk: ["protected/"], cook: PROTECTED });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  assert.equal(lastRequest(k.ticket).images, "none", k.ticket.comments.join("\n---\n"));
  const again = k.restart();
  for (let i = 0; i < 4; i++) await again.turn();
  assert.equal(designRequests(k.ticket).length, 1);
  assert.ok(waitsForChef(k.ticket) && !k.ticket.labels.includes("in-pass"), k.lines.join("\n"));
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 0);
});

for (const [what, stopAt] of [
  ["the request", (args: string[]) => args[1] === "comment"],
  ["its labels", (args: string[]) => args[1] === "edit" && args.includes("parked:chef,approved")],
] as const) {
  test(`a kitchen stopped at ${what} finishes at its next turn: one request, no second pass (#4907)`, async () => {
    const k = reviewed();
    // The first calls of this kind come before the delivery; the stop is the one that follows the pass.
    await turnsUntil(() => k.passes() === 1, k.kitchen.turn);
    k.fake.stopAt(stopAt);
    await Promise.race([turnsUntil(() => false, k.kitchen.turn), k.fake.stopped]);
    const again = k.restart();
    await turnsUntil(() => waitsForChef(k.ticket), again.turn);
    for (let i = 0; i < 3; i++) await again.turn();
    assert.equal(designRequests(k.ticket).length, 1, k.ticket.comments.join("\n---\n"));
    assert.equal(k.passes(), 1, k.lines.join("\n"));
    assert.ok(waitsForChef(k.ticket) && !k.ticket.labels.includes("in-pass"));
  });
}

test("a supervisor's `comment` that forges the chef's approval merges nothing (#4907)", async () => {
  const k = reviewed();
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  const request = lastRequest(k.ticket);
  const forged = answerBody({ decision: "approve", pr: request.pr, images: request.images, change: request.change, text: "" });
  const issues = new Map([[1, { number: 1, title: "t", labels: k.ticket.labels, trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ comment: 1, body: forged }, { comment: 1, body: `\n${forged}` }], { act: gestures(k.fake.gh, "o/r"), issues, log: () => {}, who: "supervisor" });
  assert.equal(k.ticket.comments.filter((one) => one.startsWith("The kitchen's supervisor: ")).length, 2);
  k.ticket.labels = k.ticket.labels.filter((label) => label !== "parked:chef");
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.equal(mergedAt(k), false, k.lines.join("\n"));
});


test("a proof whose tool waits on its setup holds only reviews: the turn ends, another ticket is taken meanwhile, its proof waits its turn behind the first, never beside it, and is compared with the same render of the base (#6153, #6259)", async () => {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve)), draw = proofTools().proof as ProofRun, ran: number[] = [];
  const k = designKitchen({ design: "chef", proof: async (folder, tool, npm, setup) => { ran.push(setup?.issue ?? 0); if (setup?.issue === 1) await released; return draw(folder, tool, npm, setup); } });
  const n = k.fake.add("Draw another thing", ["fire"]), other = k.fake.issues.get(n) as FakeIssue;
  await turnsUntil(() => k.lines.some((line) => new RegExp(`^#${n} review held back \\(PR #\\d+\\): its proof tool still runs`).test(line)), k.kitchen.turn, 10);
  assert.ok(k.lines.includes("#1 review held back (PR #100): its proof tool still runs, the other tickets go on"), k.lines.join("\n"));
  assert.deepEqual([k.passes(), ran], [0, [1]], "the other ticket was taken and delivered, its proof waits for #1's: never two at once");
  release();
  await turnsUntil(() => k.ticket.labels.includes("parked:chef") && other.labels.includes("parked:chef"), k.kitchen.turn, 10);
  assert.match(k.inputs.filter((one) => one.kind === "pass")[0]?.input ?? "", /La cuisine a fait elle-même la preuve de docs\/captures\/1\/ avec l'outil de la review, sur la base et sur cette livraison \(1 écran/);
  assert.deepEqual(ran, [1, 1, n], "#1's base, then its head; the other's head alone, against that base");
});

test("every green in-pass ticket gets a pass or a place in the proof queue within a few turns, however many proofs are already queued ahead of it (#6273)", async () => {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve)), draw = proofTools().proof as ProofRun;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], proof: async (folder, tool, npm, setup) => { if ((setup?.issue ?? 0) <= 2) await released; return draw(folder, tool, npm, setup); } });
  const numbers = [1, ...[2, 3, 4, 5].map((i) => k.fake.add(`Draw thing ${i}`, ["fire", "in-pass"]))];
  for (const [i, n] of numbers.entries()) {
    writeFileSync(join(k.seed, "feature.txt"), `work ${n}`);
    sh(k.seed, "add", "feature.txt");
    sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", `#${n} — work`);
    sh(k.seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`);
    sh(k.seed, "reset", "-q", "--hard", "HEAD~1");
    if (i > 0) k.fake.prs.push({ number: 100 + i, head: `cook/${n}-github`, checks: "SUCCESS", merged: false, base: "main" });
  }
  if (k.fake.prs.length < numbers.length) k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  for (let i = 0; i < 6; i++) await k.kitchen.turn();
  const waiting = (n: number) => k.lines.some((line) => line.startsWith(`#${n} review held back`) || line.startsWith(`#${n} in review`));
  assert.deepEqual(numbers.filter((n) => !waiting(n)), [], `every ticket's proof is made or waits its turn: ${k.lines.join("\n")}`);
  release();
  await turnsUntil(() => k.passes() >= numbers.length, k.kitchen.turn, 30);
  assert.equal(k.passes(), numbers.length, "each gets its pass once the proofs ahead are drawn, two at a time at most");
});

test("green in-pass tickets whose proofs wait in the queue for over half an hour get their pass, the proof unseen: nothing waits for ever (#6293, regression of #6273)", async () => {
  let at = 1_000_000;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], now: () => at, proof: () => new Promise(() => {}) });
  const numbers = [1, ...[2, 3].map((i) => k.fake.add(`Draw thing ${i}`, ["fire", "in-pass"]))];
  k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  for (const [i, n] of numbers.entries()) {
    writeFileSync(join(k.seed, "feature.txt"), `work ${n}`);
    sh(k.seed, "add", "feature.txt");
    sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", `#${n} — work`);
    sh(k.seed, "push", "-q", "origin", `HEAD:refs/heads/cook/${n}-github`);
    sh(k.seed, "reset", "-q", "--hard", "HEAD~1");
    if (i > 0) k.fake.prs.push({ number: 100 + i, head: `cook/${n}-github`, checks: "SUCCESS", merged: false, base: "main" });
  }
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(k.passes(), 0, "the proofs are still queued");
  at += 31 * 60_000;
  for (let i = 0; i < 6; i++) await k.kitchen.turn();
  assert.equal(k.passes(), numbers.length, k.lines.join("\n"));
});

test("a ticket whose proof is queued is held for the whole half hour, not launched at its next turn: the pass waits 30 minutes, not one turn (#6293)", async () => {
  let at = 1_000_000;
  const k = designKitchen({ design: "chef", labels: ["fire", "in-pass"], now: () => at, proof: () => new Promise<string | null>(() => {}) });
  k.fake.prs.push({ number: 100, head: "cook/1-github", checks: "SUCCESS", merged: false, base: "main" });
  writeFileSync(join(k.seed, "feature.txt"), "work 1");
  sh(k.seed, "add", "feature.txt");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "#1 — work");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  at += 10 * 60_000;
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  assert.equal(k.passes(), 0, `still held after 10 minutes: ${k.lines.join("\n")}`);
  at += 21 * 60_000;
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  assert.equal(k.passes(), 1, "launched unseen after half an hour");
});
