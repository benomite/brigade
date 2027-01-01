import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/shared/index.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { bodyDigest } from "../../src/ticket-store/body-digest.ts";
import { scenariosOf } from "../../src/scenarios/index.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { AGENT, fakeGh, origin, turnsUntil } from "../support/fake-kitchen.ts";

const SCENARIOS = "## Criterion 1: a blank name is refused\nGiven a blank name, the form shows an error.\n\n## Criterion 2: a long name is cut\nGiven 300 characters, 100 are kept.\n";

async function passJudging(passAnswer: string) {
  const { root, clone } = origin();
  mkdirSync(join(root, "state", "scenarios"), { recursive: true });
  writeFileSync(join(root, "state", "scenarios", "1.md"), SCENARIOS);
  const passInput = join(root, "pass-input");
  const speaking = join(root, "speaking-agent.sh");
  writeFileSync(speaking, AGENT.replace(`printf '%s\\n' '{"type":"result","result":"fine\\nVERDICT: merge"}'`, `printf '%s' "$input" > "${passInput.replaceAll("\\", "/")}"; printf '{"type":"result","result":"%s"}\\n' '${passAnswer}'`), { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  writeFileSync(join(root, "state", "scenarios", "1.source"), bodyDigest("Add a feature", fake.issues.get(issue)?.body ?? ""));
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: speaking, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => undefined,
  });
  await turnsUntil(() => fake.issues.get(issue)?.closed === true || fake.issues.get(issue)?.comments.some((body) => body.includes("refused by the pass")) === true, kitchen.turn);
  return { ticket: fake.issues.get(issue), passInput: readFileSync(passInput, "utf8") };
}

test("a delivery whose tests are green but which fails a hidden scenario goes back to the cook, naming the criterion (#6737)", async () => {
  const { ticket, passInput } = await passJudging("SCENARIO 1: held\\nSCENARIO 2: failed — criterion 2: 300 characters keep 300\\nVERDICT: merge");
  assert.match(passInput, /# Les scénarios cachés du ticket[\s\S]*## Criterion 2: a long name is cut/);
  assert.equal(ticket?.closed, false);
  assert.match(ticket?.comments.join("\n") ?? "", /refused by the pass: a hidden scenario of the ticket failed: SCENARIO 2: failed — criterion 2: 300 characters keep 300/);
});

test("a pass answer that leaves out a scenario's line is refused like one with no verdict (#6737)", async () => {
  const { ticket } = await passJudging("SCENARIO 1: held\\nVERDICT: merge");
  assert.equal(ticket?.closed, false);
  assert.match(ticket?.comments.join("\n") ?? "", /leaves out the line of scenario 2/);
});

test("a delivery that holds every hidden scenario is merged as today (#6737)", async () => {
  const { ticket } = await passJudging("SCENARIO 1: held\\nSCENARIO 2: held\\nVERDICT: merge");
  assert.equal(ticket?.closed, true);
});

test("without scenarios the verdict stands as it is (#6737)", () => {
  assert.deepEqual(scenariosOf(join(tmpdir(), "no-scenarios")).judge({ issue: 1, result: "VERDICT: merge" }, { merge: true }), { merge: true });
  assert.equal(scenariosOf(join(tmpdir(), "no-scenarios")).judge({ issue: 1, result: "" }, null), null);
});
