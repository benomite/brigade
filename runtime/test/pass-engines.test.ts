// The pass judges a delivery the same way whatever engine cooked it (#5861): its stream is read by the engine that cooked it.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claude } from "../src/engine/claude/claude.ts";
import { codex } from "../src/engine/codex/codex.ts";
import { parseVerdict } from "../src/kitchen/final-answer.ts";
import { engineOfRun, resultOf } from "../src/kitchen/runs.ts";

const lines = (...events: object[]) => events.map((one) => JSON.stringify(one)).join("\n") + "\n";
const ENGINES = [claude, codex];
const ANSWERS = ["Reading the diff.\nVERDICT: merge", "Every criterion has its test.\nVERDICT: refuse — the second criterion has no test at all, add one"];
const streams = (answer: string) => ({
  "claude-subscription": lines({ type: "system" }, { type: "result", result: answer, usage: { output_tokens: 3 } }),
  codex: lines({ type: "thread.started", thread_id: "t" }, { type: "item.completed", item: { id: "i", type: "agent_message", text: answer } }, { type: "turn.completed", usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 3 } }),
});

test("the same delivery gets the same verdict whether its stream came from Claude or from Codex", () => {
  const dir = mkdtempSync(join(tmpdir(), "pass-engines-"));
  for (const answer of ANSWERS) {
    const verdicts = Object.entries(streams(answer)).map(([id, stream]) => {
      const file = join(dir, `${id}.jsonl`);
      writeFileSync(file, stream);
      return { id, result: resultOf(file, id, ENGINES) };
    });
    assert.equal(verdicts[0]?.result, verdicts[1]?.result);
    assert.deepEqual(parseVerdict(verdicts[0]?.result ?? ""), parseVerdict(verdicts[1]?.result ?? ""));
    assert.notEqual(parseVerdict(verdicts[1]?.result ?? ""), null);
  }
  // Read with the wrong engine, a Codex stream says nothing: the engine of the run's record is the one that reads it.
  const file = join(dir, "codex.jsonl");
  assert.equal(resultOf(file, "claude-subscription", ENGINES), "");
});

test("a run with no engine in its record, or one no longer offered, is read by the default engine", () => {
  assert.equal(engineOfRun(undefined, ENGINES), claude);
  assert.equal(engineOfRun("gone", ENGINES), claude);
  assert.equal(engineOfRun("codex", ENGINES), codex);
});
