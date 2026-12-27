// A step of the turn that fails the same way for an hour is told to the supervisor as a kitchen defect, once (#6402): the
// watch of pull requests without a CI failed every minute for four days, on two projects, and no agent noticed.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import { failingSteps } from "../../src/supervision/failing-steps.ts";
import { openKitchen, ROOMY } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";

const MIN = 60_000, SECTION = "# Les étapes de la cuisine qui échouent de la même façon depuis une heure (dites une seule fois)";

test("a step failing the same way is told once it has failed for an hour, and only once; a success or another error starts the hour again (#6402)", () => {
  const clock = { now: 0 }, lines: string[] = [], steps = failingSteps(join(mkdtempSync(join(tmpdir(), "steps-")), "failing-steps.json"), () => clock.now, (line) => lines.push(line));
  const fail = (what: string, message: string) => steps.failed(what)(new Error(message));
  fail("the watch", "read 12 bytes"); clock.now = 59 * MIN; fail("the watch", "read 13 bytes");
  assert.deepEqual(steps.tell(), [], "59 minutes is not an hour");
  clock.now = 60 * MIN; fail("the watch", "read 14 bytes");
  assert.deepEqual(steps.tell(), ["the watch — read 12 bytes (since 1970-01-01T00:00:00.000Z)"], "its numbers aside, it is the same error");
  assert.deepEqual(steps.tell(), [], "told once");
  assert.equal(lines.length, 3, "each failure is still logged as it comes");
  fail("another", "boom"); clock.now = 100 * MIN; steps.ok("another")(); fail("another", "boom");
  clock.now = 150 * MIN; fail("another", "bang");
  assert.deepEqual(steps.tell(), [], "a success, then another error, start its hour again");
  clock.now = 210 * MIN;
  assert.deepEqual(steps.tell(), ["another — bang (since 1970-01-01T02:30:00.000Z)"]);
});

test("a restarted kitchen keeps its failing steps: their hour goes on and one told is not told again (#6402)", () => {
  const clock = { now: 0 }, file = join(mkdtempSync(join(tmpdir(), "steps-")), "failing-steps.json"), lines: string[] = [];
  const restarted = () => failingSteps(file, () => clock.now, (line) => lines.push(line));
  restarted().failed("the watch")(new Error("read 12 bytes"));
  clock.now = 40 * MIN; restarted().failed("the watch")(new Error("read 13 bytes"));
  clock.now = 61 * MIN;
  assert.deepEqual(restarted().tell(), ["the watch — read 12 bytes (since 1970-01-01T00:00:00.000Z)"], "the hour counts from the first failure, before the restarts");
  clock.now = 120 * MIN;
  assert.deepEqual(restarted().tell(), [], "told before the restart, it is not told again");
  const kitchen = restarted(); kitchen.ok("the watch")(); clock.now = 200 * MIN; kitchen.failed("the watch")(new Error("read 14 bytes"));
  clock.now = 261 * MIN;
  assert.deepEqual(restarted().tell(), ["the watch — read 14 bytes (since 1970-01-01T03:20:00.000Z)"], "a success, kept too, starts its hour again");
  assert.equal(lines.filter((line) => line.startsWith("the state file")).length, 0, lines.join("\n"));
});

test("a kitchen whose watch fails the same way for an hour tells its supervisor, once, as a defect of the kitchen, restarted or not (#6402)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh(), inputs: string[] = [], lines: string[] = [], clock = { now: 10 * 60 * MIN };
  const gh: Gh = (args, input) => (args[args.indexOf("-R") + 1] === "benomite/brigade" ? Promise.resolve("[]") : fake.gh(args, input));
  const open = () => openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli({ ...ENV_GIT }, clone),
    disk: { ...ROOMY, space: () => { throw new Error("statfs: EIO"); } },
    launch: (kind: Kind, cwd, _write, _calibration, input) => (kind === "supervisor" && inputs.push(input), { command: "true", args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }),
    places: () => 2, supervisorEveryMs: 15 * MIN, now: () => clock.now, log: (line) => lines.push(line),
  });
  let kitchen = open();
  const supervisorAfter = async (minutes: number) => { clock.now += minutes * MIN; const before = inputs.length; await turnsUntil(() => inputs.length > before, kitchen.turn, 20); return inputs.at(-1) as string; };
  const told = (input: string) => input.split(`${SECTION}\n\n`)[1]?.split("\n\n")[0];
  assert.equal(told(await supervisorAfter(0)), "aucune", "a step that just failed is not a defect yet");
  assert.equal(told(await supervisorAfter(30)), "aucune");
  kitchen = open(); // restarted: the hour goes on
  assert.equal(told(await supervisorAfter(31)), "the station's disk could not be watched — statfs: EIO (since 1970-01-01T10:00:00.000Z)");
  kitchen = open(); // restarted again: what was told stays told
  assert.equal(told(await supervisorAfter(20)), "aucune", "told once");
  assert.ok(lines.filter((line) => line === "the station's disk could not be watched — statfs: EIO").length >= 4, "each failure is still logged");
  const role = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8");
  assert.match(role, /\*\*Une étape de la cuisine qui échoue de la même façon depuis une heure\*\* \(« Les étapes de la cuisine qui échouent de la même façon depuis une heure »\) : chaque ligne est un défaut de la cuisine[^\n]*ton geste `kitchen` le dépose/);
});
