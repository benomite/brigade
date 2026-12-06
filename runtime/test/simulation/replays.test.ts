// The sequences the simulation found (#4936), played as normal tests: against the kitchen as it is, a sequence that found a fault, or a
// failure since fixed, breaks no rule. A failure nobody fixed yet is pinned: its test passes while the kitchen still breaks the rule, and
// fails the day it is fixed, to move the sequence to FIXED.
import assert from "node:assert/strict";
import { test } from "node:test";
import { posixOnly } from "../support/plateforme.ts";
import { FAULT_REPLAYS, FINDINGS, FIXED, type Replay } from "./replays.ts";
import { runSequence } from "./run.ts";

const quiet = async (replays: Replay[]) => {
  for (const replay of replays) {
    const { violation, log } = await runSequence(replay.steps);
    assert.equal(violation, null, `${replay.name} (seed ${replay.seed}): ${violation?.invariant}: ${violation?.message}\n${log.slice(-30).join("\n")}`);
  }
};

const posix = { skip: posixOnly("the simulation's agents are #!/bin/sh scripts and its relays read /proc") };

test("the sequences that find a fault when it is put back break no rule in the kitchen as it is", posix, () => quiet(FAULT_REPLAYS));

test("the failures the simulation found and the kitchen no longer has break no rule", posix, () => quiet(FIXED));

test("the failures the simulation found and nobody fixed yet still break their rule; the day one is fixed, its test fails and its entry moves to FIXED", posix, async () => {
  for (const finding of FINDINGS) {
    const { violation } = await runSequence(finding.steps);
    assert.equal(violation?.invariant, finding.rule, `the kitchen no longer breaks "${finding.rule}" on the sequence of seed ${finding.seed} (${finding.name}), so it was fixed: move the entry from FINDINGS to FIXED in replays.ts (${finding.finding})`);
  }
});
