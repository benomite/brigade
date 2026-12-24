// On a full state volume no take is attempted, no try is counted, and the station says "disk full" once; with room again the cook starts.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../src/kitchen/kitchen.ts";
import type { Gh } from "../src/code-host/github/gh.ts";
import type { Kind } from "../src/kitchen/runs.ts";
import { fakeGh, origin, turnsUntil } from "./support/fake-kitchen.ts";
import { openKitchen } from "./support/plain-kitchen.ts";
import { ENV_GIT } from "./outils.ts";

test("a state volume below the floor: no take, no try, one 'disk full' line; the ticket is taken once space is freed", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const writes: string[][] = [];
  const gh: Gh = (args, input) => { if (args.includes("POST") || args.includes("PATCH") || args.includes("--add-label")) writes.push(args); return fake.gh(args, input); };
  let free = 3, launched = 0;
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(mkdtempSync(join(tmpdir(), "disk-")), "state"), gh, git: gitCli({ ...ENV_GIT }, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => { launched++; return { command: agent, args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }; },
    freeMb: () => free,
    places: () => 1, log: (line) => lines.push(line),
  });
  for (let n = 0; n < 4; n++) await kitchen.turn();
  const log = lines.join("\n");
  assert.equal(launched, 0, log);
  assert.deepEqual(writes, [], "nothing is written on GitHub while the disk is full");
  assert.doesNotMatch(log, /try:|\#\d+ taken|failed/, log);
  assert.equal((log.match(/the station's disk is full: 3 MB free/g) ?? []).length, 1, "said once");
  free = 100_000;
  await turnsUntil(() => launched > 0, kitchen.turn);
  assert.ok(lines.some((line) => line.includes(`#${issue} taken`)), lines.join("\n"));
});
