import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mainRerun } from "../src/ci/main-rerun.ts";
import { mainRunnerWait } from "../src/main-runner-wait/index.ts";
import type { Run } from "../src/code-host/index.ts";

const run = (id: number, name: string, status: string, conclusion: string | null): Run => ({ id, name, event: "push", status, conclusion });
const MINUTE = 60_000;
function setup(runs: Run[], failed: Array<{ run: number; job: number }> = [{ run: 1, job: 10 }], unstarted = false) {
  const reran: number[] = [], lines: string[] = [], dir = mkdtempSync(join(tmpdir(), "rerun-")), box = { runs, at: 0 };
  const act = { runs: async () => box.runs, rerunFailed: async (id: number) => void reran.push(id), failedJobs: async () => failed, failedLogs: async () => failed.map(() => ({ name: "job", log: "boom", ...(unstarted ? { unstarted: true as const } : {}) })) }, log = (line: string) => void lines.push(line);
  const go = mainRerun({ file: join(dir, "r.json"), head: async () => "abcdef123", waitedFor: mainRunnerWait({ state: dir, act, now: () => box.at, log }), act, log });
  return { reran, lines, go, box };
}

test("a red main whose runs are over has its failed jobs run again once, and only once", async () => {
  const { reran, go } = setup([run(1, "tests", "completed", "failure"), run(2, "lint", "completed", "success")]);
  await go(); await go();
  assert.deepEqual(reran, [1]);
});

test("a main still running, green, or without run is left alone", async () => {
  for (const runs of [[run(1, "tests", "in_progress", null), run(2, "lint", "completed", "failure")], [run(1, "tests", "completed", "success")], []]) {
    const { reran, go } = setup(runs);
    await go();
    assert.deepEqual(reran, []);
  }
});

test("an older red run of a workflow whose newer run is green is not rerun", async () => {
  const { reran, go } = setup([run(1, "tests", "completed", "failure"), run(3, "tests", "completed", "success")]);
  await go();
  assert.deepEqual(reran, []);
});

test("a main run that ended without any job starting is run again with a growing delay, and never as a red main", async () => {
  const { reran, lines, go, box } = setup([run(1, "terminal-macos", "completed", "failure")], []);
  await go();
  assert.deepEqual(reran, []);
  assert.match(lines[0] as string, /infrastructure wait, not a red main/);
  box.at = 4 * MINUTE; await go();
  assert.deepEqual(reran, []);
  box.at = 5 * MINUTE; await go();
  assert.deepEqual(reran, [1]);
  box.at = 14 * MINUTE; await go();
  assert.deepEqual(reran, [1]);
  box.at = 15 * MINUTE; await go();
  assert.deepEqual(reran, [1, 1]);
});

test("a job that really failed is still run again once, not waited for", async () => {
  const { reran, lines, go } = setup([run(1, "tests", "completed", "failure")], [{ run: 1, job: 10 }]);
  await go();
  assert.deepEqual(reran, [1]);
  assert.doesNotMatch(lines.join("\n"), /infrastructure wait/);
});

test("a job cancelled without any step played is waited for, never run again at once", async () => {
  const { reran, lines, go, box } = setup([run(1, "tests", "completed", "failure")], [{ run: 1, job: 10 }], true);
  await go();
  assert.deepEqual(reran, []);
  assert.match(lines[0] as string, /infrastructure wait/);
  box.at = 5 * MINUTE; await go();
  assert.deepEqual(reran, [1]);
});

test("a job cancelled after playing steps is run again once, not waited for", async () => {
  const { reran, lines, go } = setup([run(1, "tests", "completed", "failure")], [{ run: 1, job: 10 }], false);
  await go(); await go();
  assert.deepEqual(reran, [1]);
  assert.doesNotMatch(lines.join("\n"), /infrastructure wait/);
});

test("a startup_failure run is neither waited for nor run again as an infrastructure wait", async () => {
  const { reran, lines, go, box } = setup([run(1, "tests", "completed", "startup_failure")], []);
  await go();
  box.at = 5 * MINUTE; await go();
  assert.deepEqual(reran, []);
  assert.doesNotMatch(lines.join("\n"), /infrastructure wait/);
});
