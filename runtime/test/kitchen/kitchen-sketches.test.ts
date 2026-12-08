// Sketches and the epic's three tries (split from kitchen.test.ts, #5168).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { gestures } from "../../src/kitchen/github.ts";
import { AGENT, fakeGh, origin, sh, turnsUntil, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";
import { applyAgentActions } from "../../src/kitchen/agents.ts";
import { answerBody, readRequest, type ReviewRequest } from "../../src/shared/design/review-file.ts";
import { GitTimeout } from "../../src/worktree-git.ts";
import { ENV_GIT } from "../outils.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { epicKitchen, SOUND, designKitchen } from "../support/kitchen-scenes.ts";

// Sketches and the epic's three tries (#4908, spec 8.3, 8.6).
const SKETCH_JSON = `{"question":"Which layout?","sketches":[{"letter":"A","name":"Rows","image":"a.png","reason":"Plain.","recommended":false},{"letter":"B","name":"Cards","image":"b.png","reason":"Roomy.","recommended":true}]}`;
const SKETCH_RESULT = `Two sketches are committed.\\nSKETCHES: Which layout?`;
// A cook that draws a round of sketches, or, once it reads a `choose` answer in its ticket, builds the chosen direction.
function sketchKitchen(options: { body?: string; folder?: string; draw?: string; result?: string; build?: string; buildResult?: string; design?: "auto" | "chef" } = {}) {
  const folder = options.folder ?? "docs/captures/1";
  const draw = options.draw ?? `mkdir -p ${folder}/sketches; rm -f ${folder}/sketches/*.png; for f in a b; do printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1%s' "$(git rev-list --count HEAD)$f" > ${folder}/sketches/$f.png; done; echo '${SKETCH_JSON}' > ${folder}/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;`;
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
  await turnsUntil(k.waits, k.kitchen.turn, 20);
  assert.equal(k.fake.prs.length, 0, k.lines.join("\n"));
  assert.equal(k.asked().length, 1);
  const request = readRequest(k.asked()[0] as string);
  assert.equal(request?.kind, "sketches");
  assert.equal(request?.head, sh(k.clone, "rev-parse", "refs/brigade/tickets/1").trim());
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
    await Promise.race([turnsUntil(() => false, k.kitchen.turn, 20), k.fake.stopped]);
    const again = k.restart();
    await turnsUntil(k.waits, again.turn, 20);
    for (let i = 0; i < 2; i++) await again.turn();
    assert.deepEqual([k.asked().length, k.cooks().length, k.fake.prs.length, tryLabels(k.ticket), k.waits()], [1, 1, 0, [], true], k.lines.join("\n"));
    assert.ok(!k.ticket.labels.includes("taken"));
    assert.deepEqual(readdirSync(join(k.root, "state", "kept")), []);
  });
}

test("sketches: a failure after parked:chef is set leaves the ticket published: the next turn only removes taken, with no second request (#4908, 1)", async () => {
  const k = sketchKitchen();
  k.fake.options.failWhen = (args) => args.includes("--remove-label") && args.includes("taken");
  await turnsUntil(k.waits, k.kitchen.turn, 20);
  assert.match(k.lines.join("\n"), /#1 not published \(attempt 1\/3\), retried without a cook — gh: HTTP 502/);
  assert.deepEqual([k.asked().length, k.cooks().length, k.fake.prs.length, readdirSync(join(k.root, "state", "kept"))], [1, 1, 0, []]);
});

test("sketches: a push that always fails runs exactly one cook, is retried without one, and is parked for the supervisor at the third failure (#4908, 1)", async () => {
  const k = sketchKitchen();
  // The clone's own hooks never run (git is strict there): the push goes to a place that does not exist, which no cook can change.
  sh(k.clone, "config", "remote.origin.pushurl", join(k.root, "nowhere.git"));
  await turnsUntil(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(k.cooks().length, 1, k.lines.join("\n"));
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: its delivery \(commit [0-9a-f]{40}\) could not be published 3 times in a row\./);
  assert.deepEqual([k.asked().length, k.fake.prs.length, k.ticket.labels.includes("parked:chef"), tryLabels(k.ticket)], [0, 0, false, []]);
});

const SEND_BACKS: Array<[string, Parameters<typeof sketchKitchen>[0], RegExp]> = [
  ["code changed beside the sketches", { draw: `echo more > code.txt; mkdir -p docs/captures/1/sketches; for f in a b; do printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1' > docs/captures/1/sketches/$f.png; done; echo '${SKETCH_JSON}' > docs/captures/1/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;` }, /code\.txt is changed beside the sketches/],
  ["a question that differs", { result: "Two sketches.\\nSKETCHES: Which colour?" }, /the question of the SKETCHES line is not the one of sketches\.json/],
  ["one sketch only", { draw: `mkdir -p docs/captures/1/sketches; printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1' > docs/captures/1/sketches/a.png; echo '{"question":"Which layout?","sketches":[{"letter":"A","name":"Rows","image":"a.png","reason":"","recommended":true}]}' > docs/captures/1/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;` }, /2 or 3 sketches are needed/],
  ["a file that is not a PNG", { draw: `mkdir -p docs/captures/1/sketches; printf '<svg/>' > docs/captures/1/sketches/a.png; printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1' > docs/captures/1/sketches/b.png; echo '${SKETCH_JSON}' > docs/captures/1/sketches/sketches.json; git add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches;` }, /a\.png is not a PNG image/],
];
for (const [name, options, reason] of SEND_BACKS) {
  test(`sketches: ${name} goes back to a cook as try 1, with no request and no PR (#4908, 1)`, async () => {
    const k = sketchKitchen(options);
    await turnsUntil(() => k.ticket.labels.includes("try:1"), k.kitchen.turn, 20);
    assert.match(k.ticket.comments.find((body) => body.startsWith("Sent back to a cook (try 1/3)")) ?? "", reason);
    assert.deepEqual([k.asked().length, k.fake.prs.length, k.ticket.labels.includes("parked:chef")], [0, 0, false], k.lines.join("\n"));
  });
}

test("sketches: in `auto` the SKETCHES line has no effect, the delivery is judged as any other (#4908, 1)", async () => {
  const k = sketchKitchen({ design: "auto" });
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn, 20);
  assert.deepEqual([k.asked().length, k.fake.prs[0]?.merged, k.cooks().length], [0, true, 1], k.lines.join("\n"));
});

test("sketches: choose B with a comment reaches the next cook with both, changes no try, and the built delivery merges (#4908, 1)", async () => {
  const k = sketchKitchen();
  await turnsUntil(k.waits, k.kitchen.turn, 20);
  k.answer("choose", "B, but with the title bigger");
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn, 20);
  const next = k.cooks()[1]?.input ?? "";
  assert.match(next, /decision=choose choice=B -->\nB, but with the title bigger/);
  assert.deepEqual([k.fake.prs[0]?.merged, tryLabels(k.ticket), k.cooks().length], [true, [], 2], k.lines.join("\n"));
});

test("sketches: others with a comment allows a new round and leaves the tries unchanged; an answer with the old images has no effect (#4908, 1)", async () => {
  const k = sketchKitchen();
  await turnsUntil(k.waits, k.kitchen.turn, 20);
  k.answer("others", "Something warmer");
  await turnsUntil(() => k.asked().length === 2 && k.waits(), k.kitchen.turn, 20);
  assert.match(k.cooks()[1]?.input ?? "", /decision=others -->\nSomething warmer/);
  assert.notEqual(readRequest(k.asked()[0] as string)?.images, readRequest(k.asked()[1] as string)?.images);
  // A `choose` for the first round's images is not the chef's answer to this round: the ticket waits again, no cook runs.
  k.answer("choose", "A it is", true);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.deepEqual([k.cooks().length, k.waits(), tryLabels(k.ticket)], [2, true, []], k.lines.join("\n"));
});

test("sketches: after a choice, a delivery that still has `sketches/` goes back as try 1, and so does a further SKETCHES line (#4908, 1)", async () => {
  const left = sketchKitchen({ build: `echo built > code.txt; git add -A; git -c user.email=c@k -c user.name=cook commit -qm build;` });
  await turnsUntil(left.waits, left.kitchen.turn, 20);
  left.answer("choose");
  await turnsUntil(() => left.ticket.labels.includes("try:1"), left.kitchen.turn, 20);
  assert.match(left.ticket.comments.find((body) => body.startsWith("Sent back to a cook (try 1/3)")) ?? "", /docs\/captures\/1\/sketches\/ is still there/);
  assert.equal(left.fake.prs[0]?.merged, false);
  const again = sketchKitchen({ build: `printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1%s' "more" > docs/captures/1/sketches/a.png; git add -A; git -c user.email=c@k -c user.name=cook commit -qm more;`, buildResult: "Built.\\nSKETCHES: Which layout?" });
  await turnsUntil(again.waits, again.kitchen.turn, 20);
  again.answer("choose");
  await turnsUntil(() => again.ticket.labels.includes("try:1"), again.kitchen.turn, 20);
  assert.match(again.ticket.comments.find((body) => body.startsWith("Sent back to a cook (try 1/3)")) ?? "", /the chef already chose direction B/);
  assert.equal(again.asked().length, 1);
});

const DIRECTION = `printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1' > docs/captures/7/direction.png; echo 'B: cards, "keep the title big".' > docs/captures/7/direction.md;`;
test("sketches: an epic's choice ticket merges on epic/<n> with direction.md and direction.png, and a sibling's worktree has both (#4908, 1)", async () => {
  const k = sketchKitchen({ body: "Epic: #7", folder: "docs/captures/7", build: `${DIRECTION} echo built > code.txt; git rm -rq docs/captures/7/sketches; git add -A; git -c user.email=c@k -c user.name=cook commit -qm build;` });
  await turnsUntil(k.waits, k.kitchen.turn, 20);
  assert.equal(readRequest(k.asked()[0] as string)?.kind, "sketches");
  k.answer("choose", "B");
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn, 20);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  // What GitHub does with the merged PR: the child's branch joins the epic's.
  sh(k.seed, "fetch", "-q", "origin");
  sh(k.seed, "checkout", "-q", "-B", "epic7", "origin/epic/7");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "merge", "-q", "--no-ff", "-m", "merge the choice", "origin/cook/1-github");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/epic/7");
  assert.deepEqual(sh(k.seed, "ls-tree", "--name-only", "-r", "HEAD", "docs/captures/7").trim().split("\n"), ["docs/captures/7/direction.md", "docs/captures/7/direction.png"]);
  // A sibling's cook starts from the epic's branch: both files are in its worktree.
  k.fake.add("A sibling", ["fire"], "Epic: #7");
  await turnsUntil(() => k.cooks().length === 3, k.kitchen.turn, 20);
  const sibling = join(k.root, "wt", "2-github");
  assert.ok(existsSync(join(sibling, "docs/captures/7/direction.md")) && existsSync(join(sibling, "docs/captures/7/direction.png")));
  assert.ok(!existsSync(join(sibling, "docs/captures/7/sketches")));
});

test("sketches: an epic's choice ticket delivered with no direction.png goes back to a cook as try 1 (#4908, 1)", async () => {
  const k = sketchKitchen({ body: "Epic: #7", folder: "docs/captures/7", build: `echo 'B' > docs/captures/7/direction.md; git rm -rq docs/captures/7/sketches; git add -A; git -c user.email=c@k -c user.name=cook commit -qm build;` });
  await turnsUntil(k.waits, k.kitchen.turn, 20);
  k.answer("choose", "B");
  await turnsUntil(() => k.ticket.labels.includes("try:1"), k.kitchen.turn, 20);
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
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
  assert.deepEqual(k.ticket.labels.filter((label) => label.startsWith("try:")), ["try:1"]);
  childMerged(k, "one.txt");
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 2, k.kitchen.turn, 20);
  childMerged(k, "two.txt");
  await turnsUntil(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(epicChildren(k.fake, k.epic).length, 2, k.lines.join("\n"));
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), k.ticket.labels.includes("in-pass"), tried(k.ticket).length], [["try:3"], false, 3]);
  assert.match(k.ticket.comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: refused by the pass: /);
});

test("two red CIs then one refusal give the same result (#4908, 2)", async () => {
  const k = { ...epicKitchen("auto", [], REFUSES), seed: "" };
  k.seed = join(dirname(k.fake.options.origin), "seed");
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
  childMerged(k, "one.txt");
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 2, k.kitchen.turn, 20);
  childMerged(k, "two.txt");
  (k.fake.prs[0] as FakePr).checks = "SUCCESS";
  await turnsUntil(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  assert.equal(epicChildren(k.fake, k.epic).length, 2, k.lines.join("\n"));
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), tried(k.ticket).length], [["try:3"], 3]);
});

test("the same head read again over turns and after a restart counts once; a conflict counts for nothing (#4908, 2)", async () => {
  const k = epicKitchen("auto", [], REFUSES);
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  // Stopped after the try is written, before the child opens: the next kitchen opens the child and counts nothing more.
  k.fake.stopAt((args) => args[0] === "issue" && args[1] === "create");
  await Promise.race([turnsUntil(() => false, k.kitchen.turn, 20), k.fake.stopped]);
  const again = k.restart();
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 1, again.turn, 20);
  // The child closed with no change to the branch: the same head is red again, and still counts once.
  for (const one of epicChildren(k.fake, k.epic)) one.closed = true;
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 2, again.turn, 20);
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), tried(k.ticket).length], [["try:1"], 1], k.lines.join("\n"));
  // A conflict on a new head opens its child and counts nothing.
  const conflict = epicKitchen("auto", [], REFUSES);
  (conflict.fake.prs[0] as FakePr).conflicting = true;
  await turnsUntil(() => epicChildren(conflict.fake, conflict.epic).length === 1, conflict.kitchen.turn, 20);
  assert.deepEqual([conflict.ticket.labels.filter((label) => label.startsWith("try:")), tried(conflict.ticket).length], [[], 0]);
});

test("an epic's final PR with no captures counts one try and opens one captures ticket; that ticket failing three times is parked itself, and no second one opens (#4908, 2)", async () => {
  const k = epicKitchen("auto", [], SOUND, "chef");
  const child = () => [...k.fake.issues.values()].find((one) => /^Captures of epic #\d+$/m.test(one.body)) as FakeIssue;
  await turnsUntil(() => child()?.labels.includes("parked") === true, k.kitchen.turn, 20);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal([...k.fake.issues.values()].filter((one) => /^Captures of epic #\d+$/m.test(one.body)).length, 1, k.lines.join("\n"));
  assert.match(child().comments.at(-1) ?? "", /^Parked for the supervisor: refused 3 times\. Last reason: .*review\.json is missing/);
  assert.deepEqual([k.ticket.labels.filter((label) => label.startsWith("try:")), k.ticket.labels.includes("parked"), tried(k.ticket).length], [["try:1"], false, 1]);
});

test("an epic's third try, on out-of-date or missing captures, parks it and opens no captures ticket (#4908, 2)", async () => {
  const k = epicKitchen("auto", [], SOUND, "chef");
  k.ticket.labels.push("try:2");
  await turnsUntil(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  assert.deepEqual([epicChildren(k.fake, k.epic).length, k.ticket.labels.filter((label) => label.startsWith("try:")), k.ticket.labels.includes("in-pass")], [0, ["try:2", "try:3"].filter((label) => k.ticket.labels.includes(label)).slice(-1), false], k.lines.join("\n"));
});

test("an epic parked at its third try, once unparked, goes back to the pass with its tries from zero: the old try comment of its head parks it no more (#5105, 1)", async () => {
  const k = epicKitchen("auto", [], REFUSES);
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  k.ticket.labels.push("try:2");
  await turnsUntil(() => k.ticket.labels.includes("parked"), k.kitchen.turn, 20);
  assert.deepEqual([tried(k.ticket).length, epicChildren(k.fake, k.epic).length, k.ticket.labels.includes("in-pass")], [1, 0, false], k.lines.join("\n"));
  // The supervisor unparks it, and no one changes another label.
  const issues = new Map([[k.epic, { number: k.epic, title: k.ticket.title, labels: [...k.ticket.labels], trusted: true, dependsOn: [] }]]);
  await applyAgentActions([{ unpark: k.epic }], { act: gestures(k.fake.gh, "o/r"), issues, log: () => {}, who: "supervisor" });
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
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
  await turnsUntil(() => k.ticket.labels.includes("parked:chef"), k.kitchen.turn, 20);
  (k.fake.prs[0] as FakePr).checks = "FAILURE";
  k.ticket.comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  k.ticket.labels = k.ticket.labels.filter((label) => label !== "parked:chef");
  await turnsUntil(() => epicChildren(k.fake, k.epic).length === 1, k.kitchen.turn, 20);
  for (let i = 0; i < 2; i++) await k.kitchen.turn();
  assert.equal(k.fake.prs[0]?.merged, false);
  assert.match(epicChildren(k.fake, k.epic)[0]?.body ?? "", /the CI is red/);
  assert.deepEqual([epicChildren(k.fake, k.epic).length, tried(k.ticket).length, k.ticket.labels.filter((label) => /^try:|^approved$|^parked/.test(label)), k.ticket.labels.includes("in-pass")], [1, 0, ["try:2"], true], k.lines.join("\n"));
});
