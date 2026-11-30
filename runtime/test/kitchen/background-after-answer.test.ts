// An agent that gave its final answer is stopped with its background commands: the one that ends later starts no turn (#5004).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { finalAnswer } from "../../src/final-answer.ts";
import { listRuns, startRun } from "../../src/kitchen/runs.ts";
import { ENV_ENFANT, jusqua, repertoireTemporaire } from "../outils.ts";

test("a background command ending after the final answer starts no new turn", async (t) => {
  const dir = repertoireTemporaire(t);
  const late = join(dir, "late");
  const fake = join(dir, "fake-claude.sh");
  // The agent answers, then waits for its background command, whose end starts a second turn — as `claude -p` does.
  writeFileSync(fake, `#!/usr/bin/env bash
echo '{"type":"result","result":"final answer"}'
( sleep 1; touch "${late}" ) &
wait
echo '{"type":"assistant","message":"second turn"}'
echo '{"type":"result","result":"second answer"}'
`);
  chmodSync(fake, 0o755);
  const root = join(dir, "runs");
  mkdirSync(root);
  startRun(root, { kind: "cook", issue: 1, pr: null, worktree: null }, { command: fake, args: [], input: "", cwd: dir, env: { ...ENV_ENFANT }, secrets: {} });
  await jusqua(() => listRuns(root).finished.length === 1);
  const [run] = listRuns(root).finished;
  const stream = readFileSync(join(run!.dir, "stream.jsonl"), "utf8");
  assert.equal(finalAnswer(stream).text, "final answer");
  assert.ok(!stream.includes("second"), stream);
  // Its background command did not outlive it.
  assert.ok(!existsSync(late));
});
