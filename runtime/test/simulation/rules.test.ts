// The rules of the simulation (#4936), one by one: each fires on the mistake it names, and stays quiet on the right thing. The faults
// (faults.test.ts) prove the whole simulation finds a real mistake; these prove each rule alone, and that a failure shrinks.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fakeGh } from "../support/fake-kitchen.ts";
import { newFacts, rules, type Facts, type Launch } from "./rules.ts";
import { report, shrink, type Found, type Outcome } from "./run.ts";
import { generate, type Step } from "./steps.ts";
import { failLog } from "./world.ts";

const dir = mkdtempSync(join(tmpdir(), "rules-"));
const ended = (name: string) => { const file = join(dir, name); writeFileSync(file, "ended"); return file; };
const launch = (kind: Launch["kind"], issue: number, over: Partial<Launch> = {}): Launch => ({ id: 1, kind, issue, act: "good-plain", name: `${kind}-${issue}`, exit: join(dir, "never"), gate: null, ...over });
const pr = (issue: number, over: Record<string, unknown> = {}) => ({ number: 100, head: `cook/${issue}-github`, checks: "SUCCESS" as const, merged: false, base: "main", ...over });
function world(...labels: string[][]) {
  const fake = fakeGh();
  const facts = newFacts(fake, "");
  for (const one of labels) facts.tickets.push(fake.add("A ticket", one));
  return { fake, facts };
}
const broken = (facts: Facts) => facts.violation?.invariant ?? null;

test("a ticket never has two agents at once: a second one launched while the first has not ended breaks the rule", () => {
  const { facts } = world(["fire"]);
  facts.launches.push(launch("cook", 1));
  rules.onLaunch(facts, launch("pass", 1, { id: 2 }), false);
  assert.equal(broken(facts), "one-agent-per-ticket");
  const quiet = world(["fire"]).facts;
  quiet.launches.push(launch("cook", 1, { exit: ended("cook-ended") }));
  rules.onLaunch(quiet, launch("pass", 1, { id: 2 }), false);
  assert.equal(broken(quiet), null);
});

test("a run launched over one the kitchen has not read yet breaks the rule: its answer is lost", () => {
  const { facts } = world(["fire"]);
  rules.onLaunch(facts, launch("cook", 1), true);
  assert.equal(broken(facts), "answer-lost");
});

test("a cook is relaunched only when something happened to the ticket since its last launch, and a second relaunch needs a second reason", () => {
  const { facts } = world(["fire"]);
  rules.onLaunch(facts, launch("cook", 1), false);
  facts.launches.push(launch("cook", 1, { exit: ended("first-cook") }));
  rules.onLaunch(facts, launch("cook", 1, { id: 2 }), false);
  assert.equal(broken(facts), "no-cook-without-cause");
  const fine = world(["fire"]).facts;
  fine.launches.push(launch("cook", 1, { exit: ended("another-cook") }));
  fine.cause(1, "ci-red");
  rules.onLaunch(fine, launch("cook", 1, { id: 2 }), false);
  assert.equal(broken(fine), null);
  fine.launches.push(launch("cook", 1, { id: 2, exit: ended("second-cook") }));
  rules.onLaunch(fine, launch("cook", 1, { id: 3 }), false);
  assert.equal(broken(fine), "no-cook-without-cause");
});

test("a ticket that waits for an open ticket, or that is on no rail, is never cooked", () => {
  const waiting = world(["fire"], ["fire"]);
  waiting.facts.waits.set(1, 2);
  rules.onLaunch(waiting.facts, launch("cook", 1), false);
  assert.equal(broken(waiting.facts), "taken-while-waiting");
  const parked = world(["human"]);
  rules.onLaunch(parked.facts, launch("cook", 1), false);
  assert.equal(broken(parked.facts), "taken-off-the-rail");
});

test("a ticket is cooked at most fourteen times in one world", () => {
  const { facts } = world(["fire"]);
  for (let i = 0; i < 14; i++) facts.launches.push(launch("cook", 1, { id: i + 1, exit: ended(`loop-${i}`) }));
  facts.cause(1, "ci-red");
  rules.onLaunch(facts, launch("cook", 1, { id: 15 }), false);
  assert.equal(broken(facts), "cook-loop");
});

test("a merge needs the chef's answer to the very change merged: none, a change after the answer, or an answer given before any request never merges a risk file", () => {
  const request = "The pass approves PR #100, but it touches a risk zone (feature.txt): it waits for the chef to merge it.\n\n<!-- brigade:merge-request pr=100 change=abc head=1111111 -->";
  const merge = (answer: "none" | "before" | "after", head: string) => {
    const { facts } = world(["fire"]);
    facts.riskContent = (sha) => `change of ${sha}`;
    if (answer === "before") rules.onChef(facts, 1, true);
    rules.onComment(facts, 1, request);
    if (answer === "after") rules.onChef(facts, 1, true);
    rules.onMerge(facts, pr(1) as never, 1, head);
    return broken(facts);
  };
  assert.equal(merge("after", "1111111"), null);
  assert.equal(merge("none", "1111111"), "approval-not-for-this-change");
  assert.equal(merge("before", "1111111"), "approval-not-for-this-change");
  assert.equal(merge("after", "2222222"), "approval-not-for-this-change");
  // A change that touches no risk file needs no approval, and an epic's child goes to its epic's branch.
  const plain = world(["fire"]).facts;
  rules.onMerge(plain, pr(1) as never, 1, "3333333");
  assert.equal(broken(plain), null);
});

test("a refusal by the pass cancels the chef's approval, and a pull request is merged once", () => {
  const { facts } = world(["fire"]);
  facts.riskContent = () => "change";
  rules.onComment(facts, 1, "The pass approves PR #100, but it touches a risk zone (feature.txt): it waits for the chef to merge it.\n\n<!-- brigade:merge-request pr=100 change=abc head=1111111 -->");
  rules.onChef(facts, 1, true);
  rules.onComment(facts, 1, "Sent back to a cook (try 1/3): refused by the pass: the tests are missing");
  rules.onMerge(facts, pr(1) as never, 1, "1111111");
  assert.equal(broken(facts), "approval-not-for-this-change");
  const twice = world(["fire"]).facts;
  rules.onMerge(twice, pr(1, { base: "epic/3" }) as never, 1, "1111111");
  rules.onMerge(twice, pr(1, { base: "epic/3" }) as never, 1, "1111111");
  assert.equal(broken(twice), "answer-applied-twice");
});

test("a try counted for a red CI is never counted for tests the base already fails, whatever else it fails; a try counted for something else is not about the CI", () => {
  const lost = (own: string[], base: string[], said: string, epic = false) => {
    const { fake, facts } = world(["in-pass"]);
    fake.prs.push(pr(1, { checks: "FAILURE", log: failLog(own) }) as never);
    facts.baseState = "red";
    facts.baseFails = base;
    rules.onComment(facts, 1, said);
    if (!epic) rules.onLabels(facts, 1, ["try:1"]);
    return broken(facts);
  };
  const red = "Sent back to a cook (try 1/3): the CI is red: a test";
  assert.equal(lost(["a test"], ["a test", "b test"], red), "try-lost-to-the-base");
  assert.equal(lost(["a test", "mine"], ["a test", "b test"], red), null);
  assert.equal(lost(["a test"], [], red), null);
  assert.equal(lost(["a test"], ["a test"], "Sent back to a cook (try 1/3): refused by the pass: it gave no verdict"), null);
  assert.equal(lost(["a test"], ["a test"], "The kitchen: try 1/3 of this epic's pull request, at 1f65f25b72: the CI is red: a test.", true), "try-lost-to-the-base");
});

test("a gesture of an agent's answer is made once: two refusals for one refusing pass, two parkings for one cook that parked", () => {
  const { facts } = world(["fire"]);
  facts.launches.push(launch("pass", 1, { act: "refuse" }));
  rules.onComment(facts, 1, "Sent back to a cook (try 1/3): refused by the pass: the tests are missing");
  rules.afterStep(facts);
  assert.equal(broken(facts), null);
  rules.onComment(facts, 1, "Sent back to a cook (try 2/3): refused by the pass: the tests are missing");
  rules.afterStep(facts);
  assert.equal(broken(facts), "answer-applied-twice");
  const parked = world(["fire"]).facts;
  rules.onComment(parked, 1, "Parked for the chef by its cook: which text?");
  rules.afterStep(parked);
  assert.equal(broken(parked), "answer-applied-twice");
});

test("once the world is quiet, a ticket is merged, closed with a reason, parked with a reason, or waits for a ticket it names; any other is left hanging", () => {
  const end = (setup: (w: ReturnType<typeof world>) => void, ...labels: string[][]) => {
    const w = world(...labels);
    setup(w);
    rules.atEnd(w.facts);
    return broken(w.facts);
  };
  assert.equal(end(() => {}, ["fire"]), "ticket-left-hanging");
  assert.equal(end(() => {}, ["taken"]), "ticket-left-hanging");
  assert.equal(end(({ fake }) => fake.prs.push(pr(1, { checks: "SUCCESS" }) as never), ["in-pass"]), "ticket-left-hanging");
  assert.equal(end(() => {}, ["parked"]), "parked-without-a-reason");
  assert.equal(end(({ facts }) => rules.onComment(facts, 1, "Parked for the supervisor: refused 3 times."), ["parked"]), null);
  assert.equal(end(({ facts }) => rules.onComment(facts, 1, "The pass approves PR #100, but it waits"), ["parked:chef", "approved"]), null);
  assert.equal(end(({ fake }) => { (fake.issues.get(1) as { closed: boolean }).closed = true; }, ["fire"]), "closed-without-a-reason");
  assert.equal(end(({ fake }) => { (fake.issues.get(1) as { closed: boolean }).closed = true; fake.prs.push(pr(1, { merged: true }) as never); }, ["fire"]), null);
  assert.equal(end(({ facts }) => facts.waits.set(1, 2), ["fire"], ["parked"]), "parked-without-a-reason");
  assert.equal(end(({ facts, fake }) => { facts.waits.set(1, 2); rules.onComment(facts, 2, "Parked for the supervisor: x"); void fake; }, ["fire"], ["parked"]), null);
  assert.equal(end(() => {}, ["human"]), null);
});

test("a sequence is a list of plain steps: a seed always gives the same one, which survives being saved and replayed", () => {
  assert.deepEqual(generate(7), generate(7));
  assert.notDeepEqual(generate(7), generate(8));
  assert.deepEqual(JSON.parse(JSON.stringify(generate(7))), generate(7));
  assert.equal(generate(3, 40).length >= 40, true);
});

test("a failing sequence shrinks to the shortest that still breaks the same rule, and keeps the steps the failure needs, in order", async () => {
  const steps = generate(11, 30);
  const needed = [steps[4] as Step, steps[17] as Step, steps[26] as Step];
  let runs = 0;
  const run = async (candidate: readonly Step[]): Promise<Outcome> => {
    runs += 1;
    const at = needed.map((one) => candidate.indexOf(one));
    const inOrder = at.every((one, i) => one !== -1 && (i === 0 || one > (at[i - 1] as number)));
    return { violation: inOrder ? { invariant: "the-rule", message: "broken", step: candidate.length } : null, log: [] };
  };
  const shrunk = await shrink(steps, "the-rule", 400, run);
  assert.deepEqual(shrunk, needed);
  assert.ok(runs < 400);
  // A sequence that breaks another rule is not the same failure.
  const other = await shrink(steps, "another-rule", 50, run);
  assert.deepEqual(other, steps);
});

test("the first four hundred seeds mix every kind of event: deliveries and refusals, conflicts, red CIs, network failures, restarts, kitchens stopped mid-turn, the chef's late and repeated answers, agents that forge, epics", () => {
  const steps = Array.from({ length: 400 }, (_, i) => generate(i + 1)).flat();
  const seen = (pick: (step: Step) => string | undefined) => [...new Set(steps.map(pick).filter((one): one is string => one !== undefined))].sort();
  assert.deepEqual(seen((step) => step.op), ["advance", "base", "chef", "ci", "conflict", "crash", "epic", "file", "git-fail", "habit", "merge-fail", "net", "push", "release", "restart", "script", "turn", "unpark"]);
  assert.deepEqual(seen((step) => (step.op === "script" && step.role === "cook" ? step.act : undefined)), ["crash", "depends", "done", "forge", "good-plain", "good-risk", "nothing", "park", "stuck"]);
  assert.deepEqual(seen((step) => (step.op === "script" && step.role === "pass" ? step.act : undefined)), ["crash", "forge", "merge", "no-verdict", "refuse"]);
  assert.deepEqual(seen((step) => (step.op === "script" && step.act === "chaos" ? step.gestures?.map((one) => one.gesture).join() : undefined)).join().split(",").filter((one, i, all) => all.indexOf(one) === i).sort(), ["close", "comment-marker", "comment-merge", "drop-approval", "fire", "park", "unpark"]);
  assert.deepEqual(seen((step) => (step.op === "chef" ? `${step.answer}:${step.lift}` : undefined)), ["gesture-merge:false", "gesture-merge:true", "merge:false", "merge:true", "noise:false", "noise:true", "words:false", "words:true"]);
  assert.deepEqual(seen((step) => (step.op === "ci" ? `${step.result}:${step.when}` : undefined)), ["green:next", "green:now", "red:next", "red:now", "running:next", "running:now"]);
  assert.deepEqual(seen((step) => (step.op === "base" ? step.state : undefined)), ["green", "missing", "red"]);
  assert.deepEqual(seen((step) => (step.op === "git-fail" ? step.mode : step.op === "net" ? `net-${step.landed}-${step.reads}` : step.op === "crash" ? `crash-${step.landed}` : undefined)), ["crash-false", "crash-true", "net-false-false", "net-false-true", "net-true-false", "net-true-true", "network", "rejected"]);
});

test("a failure is reported with its seed, the rule and why, the shortest sequence, that sequence as a test to paste, and the log", () => {
  const steps = generate(5, 10);
  const found: Found = { seed: 5, invariant: "no-cook-without-cause", message: "a cook was launched again on #1", steps, shrunk: steps.slice(0, 2), log: ["launch cook #1 good-plain"] };
  const text = report(found, "(1 lane found one)\n");
  assert.match(text, /^seed 5: no-cook-without-cause — a cook was launched again on #1\n\(1 lane found one\)\n/);
  assert.match(text, /the shortest sequence that breaks it \(2 of 10 steps\):\n  \{"op":/);
  assert.match(text, /as a test:\ntest\("seed 5: no-cook-without-cause", async \(\) => \{\n  const \{ violation \} = await runSequence\(\[/);
  assert.match(text, /launch cook #1 good-plain$/);
  const pasted = /runSequence\((\[[\s\S]*?\])\);\n/.exec(text)?.[1] ?? "";
  assert.deepEqual(JSON.parse(pasted), found.shrunk);
});
