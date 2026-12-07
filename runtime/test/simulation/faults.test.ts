// The first proof of the simulation (#4936): the mistakes behind #4878, #4880 and #4919 are put back in the kitchen, one at a time, and the
// simulation finds each. The sequence of the seed that found it (replays.ts) is played against the faulty kitchen in a process of its own,
// where it breaks the rule the fault names; against the kitchen as it is it breaks none (replays.test.ts).
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { posixOnly } from "../support/plateforme.ts";
import { promisify } from "node:util";
import { ENV_ENFANT } from "../outils.ts";
import { applyFault, FAULTS } from "./faults.ts";
import { FAULT_REPLAYS } from "./replays.ts";

const runtime = join(import.meta.dirname, "..", "..");

const posix = { skip: posixOnly("the simulation's agents are #!/bin/sh scripts and its relays read /proc") };

test("a fault replaces text that is in the kitchen, once; a fault whose text is gone fails loudly instead of testing nothing", () => {
  for (const fault of FAULTS) {
    for (const edit of fault.edits) {
      const source = readFileSync(join(runtime, edit.file), "utf8");
      assert.equal(source.split(edit.from).length - 1, 1, `${fault.name}: "${edit.from}" is not once in ${edit.file}`);
      assert.notEqual(applyFault(fault, edit.file, source), source);
    }
  }
  const [fault] = FAULTS as [(typeof FAULTS)[number]];
  assert.throws(() => applyFault(fault, fault.edits[0]?.file as string, "export const nothing = 1;"), /the text to replace is no longer in/);
  assert.equal(applyFault(fault, "src/other.ts", "export const nothing = 1;"), "export const nothing = 1;");
});

test("every fault has the sequence that finds it, and the rule that sequence breaks is the one the fault names", () => {
  assert.deepEqual(FAULT_REPLAYS.map((replay) => replay.fault).sort(), FAULTS.map((fault) => fault.name).sort());
  for (const replay of FAULT_REPLAYS) assert.equal(FAULTS.find((fault) => fault.name === replay.fault)?.rule, replay.rule, replay.fault);
  assert.deepEqual([...new Set(FAULTS.map((fault) => fault.ticket))].sort(), [4878, 4880, 4919]);
});

const child = (args: string[], fault: string) => promisify(execFile)(process.execPath, ["--import", join(import.meta.dirname, "fault.ts"), join(import.meta.dirname, "cli.ts"), ...args], { env: { ...ENV_ENFANT, BRIGADE_SIMULATION_FAULT: fault }, encoding: "utf8" }).then(
  (out) => ({ ...out, code: 0 }),
  (error: { stdout: string; stderr: string; code: number }) => ({ stdout: error.stdout, stderr: error.stderr, code: error.code }),
);

test("the simulation finds each fault put back, #4878 twice, #4880 and #4919: the sequence that found it breaks the rule the fault names", posix, async () => {
  const dir = mkdtempSync(join(tmpdir(), "fault-"));
  const outcomes = await Promise.all(FAULT_REPLAYS.map(async (replay, index) => {
    const file = join(dir, `${index}.json`);
    writeFileSync(file, JSON.stringify(replay.steps));
    return { replay, ...(await child(["--steps", file], replay.fault)) };
  }));
  for (const { replay, stdout, stderr, code } of outcomes) {
    assert.equal(code, 1, `${replay.fault}: ${stdout}${stderr}`);
    assert.match(stdout, new RegExp(`^${replay.rule} — `), `${replay.fault}: ${stdout}`);
  }
});

test("a search that finds a failure prints its seed, the rule broken, a sequence that breaks it and that sequence as a test (`--budget 0`: not shrunk here, the shrinking has its own tests)", posix, async () => {
  const replay = FAULT_REPLAYS.find((one) => one.seed !== null) as (typeof FAULT_REPLAYS)[number];
  const { stdout, code } = await child(["--from", String(replay.seed), "--count", "1", "--workers", "1", "--budget", "0", "--rule", replay.rule], replay.fault);
  assert.equal(code, 1, stdout);
  assert.match(stdout, new RegExp(`^seed ${replay.seed}: ${replay.rule} — `));
  assert.match(stdout, /the shortest sequence that breaks it \((\d+) of \d+ steps\):\n/);
  assert.match(stdout, /\nas a test:\ntest\("seed \d+: [a-z-]+", async \(\) => \{\n  const \{ violation \} = await runSequence\(\[/);
});
