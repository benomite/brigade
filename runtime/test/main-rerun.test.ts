import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mainRerun } from "../src/ci/main-rerun.ts";
import type { Run } from "../src/code-host/host.ts";

const run = (id: number, name: string, status: string, conclusion: string | null): Run => ({ id, name, event: "push", status, conclusion });
function setup(runs: Run[]) {
  const reran: number[] = [], file = join(mkdtempSync(join(tmpdir(), "rerun-")), "r.json"), box = { runs };
  const go = mainRerun({ file, head: async () => "abcdef123", act: { runs: async () => box.runs, rerunFailed: async (id: number) => void reran.push(id) }, log: () => {} });
  return { reran, go, box };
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
