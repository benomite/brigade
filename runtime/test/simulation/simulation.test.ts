// The real kitchen in simulated worlds (#4936): a real git origin and clone, a fake GitHub and fake agents, and a sequence of events.
// The first tests walk the world by hand, to show it is the kitchen at work and not a stage; the others play the sequences of a few seeds,
// which must break no rule. A longer search is `npm --prefix runtime run simulate` (docs/runtime/simulation.md).
import assert from "node:assert/strict";
import { test } from "node:test";
import { posixOnly } from "../support/plateforme.ts";
import { runSequence } from "./run.ts";
import { generate, type Step } from "./steps.ts";
import { openWorld } from "./world.ts";

async function play(steps: Step[]) {
  const world = await openWorld();
  try {
    for (const [index, step] of steps.entries()) await world.step(step, index);
    await world.finish();
    return { facts: world.facts, violation: world.violation(), log: world.log() };
  } finally {
    world.close();
  }
}
const turns = (count: number): Step[] => Array.from({ length: count }, () => ({ op: "turn", minutes: 1 }));

const posix = { skip: posixOnly("the simulation's agents are #!/bin/sh scripts and its relays read /proc") };

test("in a simulated world a ticket is cooked, delivered, judged and merged by the real kitchen, and closes", posix, async () => {
  const { facts, violation, log } = await play([{ op: "file", label: "fire" }, ...turns(4)]);
  assert.equal(violation, null, log.join("\n"));
  assert.equal(facts.fake.issues.get(1)?.closed, true, log.join("\n"));
  assert.deepEqual(facts.fake.prs.map((pr) => [pr.number, pr.merged]), [[100, true]]);
  assert.deepEqual(facts.launches.filter((launch) => launch.issue === 1).map((launch) => launch.kind), ["cook", "pass"]);
});

test("a delivery in a risk zone waits for the chef with its request, and is merged once the chef answers merge", posix, async () => {
  const asked: Step[] = [{ op: "habit", act: "good-risk" }, { op: "file", label: "fire" }, ...turns(3)];
  const { facts, violation, log } = await play([...asked, { op: "chef", ticket: 0, answer: "merge", lift: true }, ...turns(2)]);
  assert.equal(violation, null, log.join("\n"));
  assert.equal(facts.fake.issues.get(1)?.closed, true, log.join("\n"));
  const waiting = await play(asked);
  assert.equal(waiting.violation, null, waiting.log.join("\n"));
  assert.equal(waiting.facts.fake.issues.get(1)?.closed, false);
  assert.deepEqual(waiting.facts.fake.issues.get(1)?.labels.filter((label) => label.startsWith("parked") || label === "approved").sort(), ["approved", "parked:chef"]);
  assert.match((waiting.facts.kitchen.get(1) ?? []).at(-1) ?? "", /^The pass approves PR #100, but it touches a risk zone/);
});

test("network failures, a restart and a kitchen stopped in the middle of a turn still end with the ticket merged", posix, async () => {
  const { facts, violation, log } = await play([
    { op: "file", label: "fire" },
    { op: "net", calls: 3, landed: true, reads: true },
    { op: "git-fail", times: 2, mode: "network" },
    { op: "turn", minutes: 1 },
    { op: "crash", call: 4, landed: true },
    { op: "restart" },
    ...turns(4),
  ]);
  assert.equal(violation, null, log.join("\n"));
  assert.equal(facts.fake.issues.get(1)?.closed, true, log.join("\n"));
});

test("an epic is split into children that go to its branch, then its own pull request is judged and merged", posix, async () => {
  const { facts, violation, log } = await play([{ op: "epic", children: 2 }, ...turns(5)]);
  assert.equal(violation, null, log.join("\n"));
  assert.deepEqual([1, 2, 3].map((n) => facts.fake.issues.get(n)?.closed), [true, true, true], log.join("\n"));
  assert.deepEqual(facts.fake.prs.map((pr) => [pr.base, pr.merged]).sort(), [["epic/1", true], ["epic/1", true], ["main", true]]);
});

// Seeds whose sequences break no rule today, three worlds at a time. A seed whose sequence the kitchen breaks is kept in replays.ts, as the
// sequence it shrinks to.
test("the kitchen keeps its rules in the sequences of seeds 1 to 6", posix, async () => {
  const seeds = [1, 2, 3, 4, 5, 6];
  for (let at = 0; at < seeds.length; at += 3) {
    const outcomes = await Promise.all(seeds.slice(at, at + 3).map(async (seed) => ({ seed, ...(await runSequence(generate(seed, 20))) })));
    for (const { seed, violation, log } of outcomes) assert.equal(violation, null, `seed ${seed}, ${violation?.invariant}: ${violation?.message}\n${log.slice(-40).join("\n")}`);
  }
});
