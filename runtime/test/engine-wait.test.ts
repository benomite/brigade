// With the engine's quota used up and no fallback, the kitchen waits for the quota's end through its turns: nothing starts, no try is
// counted, the ticket is neither commented nor parked; when the quota's end has passed, the cook starts.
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

test("no engine can start an agent: the kitchen starts none, counts no try, and takes the ticket once the quota's end has passed", async () => {
  const { root, clone, agent } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const writes: string[][] = [];
  const gh: Gh = (args, input) => { if (args.includes("POST") || args.includes("PATCH") || args.includes("--add-label")) writes.push(args); return fake.gh(args, input); };
  let waiting: number | null = 5_000, launched = 0;
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(mkdtempSync(join(tmpdir(), "wait-")), "state"), gh, git: gitCli({ ...ENV_GIT }, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => { launched++; return { command: agent, args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }; },
    quotaWait: () => waiting,
    places: () => 1, log: (line) => lines.push(line),
  });
  for (let n = 0; n < 4; n++) await kitchen.turn();
  const log = lines.join("\n");
  assert.equal(launched, 0, log);
  assert.deepEqual(writes, [], "nothing is written on GitHub while the kitchen waits");
  assert.doesNotMatch(log, /try:|taken|failed/, log);
  assert.equal((log.match(/no agent starts until/g) ?? []).length, 1, "said once");
  waiting = null;
  await turnsUntil(() => launched > 0, kitchen.turn);
  assert.ok(lines.some((line) => line.includes(`#${issue} taken`)), log);
});
