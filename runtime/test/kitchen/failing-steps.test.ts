// A step of the turn that fails the same way for an hour is told to the supervisor as a kitchen defect, once (#6402): the
// watch of pull requests without a CI failed every minute for four days, on two projects, and no agent noticed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import type { Gh } from "../../src/code-host/github/gh.ts";
import { failingSteps } from "../../src/failing-steps.ts";
import { openKitchen, ROOMY } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";

const MIN = 60_000, SECTION = "# Les étapes de la cuisine qui échouent de la même façon depuis une heure (dites une seule fois)";

test("a step failing the same way is told once it has failed for an hour, and only once; a success or another error starts the hour again (#6402)", () => {
  const clock = { now: 0 }, lines: string[] = [], steps = failingSteps(() => clock.now, (line) => lines.push(line));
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

test("a kitchen whose watch fails the same way for an hour tells its supervisor, once, as a defect of the kitchen (#6402)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh(), inputs: string[] = [], lines: string[] = [], clock = { now: 10 * 60 * MIN };
  const gh: Gh = (args, input) => (args[args.indexOf("-R") + 1] === "benomite/brigade" ? Promise.resolve("[]") : fake.gh(args, input));
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli({ ...ENV_GIT }, clone),
    disk: { ...ROOMY, space: () => { throw new Error("statfs: EIO"); } },
    launch: (kind: Kind, cwd, _write, _calibration, input) => (kind === "supervisor" && inputs.push(input), { command: "true", args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }),
    places: () => 2, supervisorEveryMs: 15 * MIN, now: () => clock.now, log: (line) => lines.push(line),
  });
  const supervisorAfter = async (minutes: number) => { clock.now += minutes * MIN; const before = inputs.length; await turnsUntil(() => inputs.length > before, kitchen.turn, 20); return inputs.at(-1) as string; };
  const told = (input: string) => input.split(`${SECTION}\n\n`)[1]?.split("\n\n")[0];
  assert.equal(told(await supervisorAfter(0)), "aucune", "a step that just failed is not a defect yet");
  assert.equal(told(await supervisorAfter(30)), "aucune");
  assert.equal(told(await supervisorAfter(31)), "the station's disk could not be watched — statfs: EIO (since 1970-01-01T10:00:00.000Z)");
  assert.equal(told(await supervisorAfter(20)), "aucune", "told once");
  assert.ok(lines.filter((line) => line === "the station's disk could not be watched — statfs: EIO").length >= 4, "each failure is still logged");
  const role = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/supervisor.md"), "utf8");
  assert.match(role, /\*\*Une étape de la cuisine qui échoue de la même façon depuis une heure\*\* \(« Les étapes de la cuisine qui échouent de la même façon depuis une heure »\) : chaque ligne est un défaut de la cuisine[^\n]*ton geste `kitchen` le dépose/);
});
