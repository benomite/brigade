// The time of each step of the newcomer path (#5597): the steps are driven with fakes and read back from the file.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { followTheDemo, startTheDemo } from "../src/demo/follow.ts";
import type { Result, Run } from "../src/account/demo/demo.ts";
import { recordFollowed, recordPrerequisites, recorderOfTimes, readTheTimes, STEPS } from "../src/newcomer-times.ts";

const ok = (stdout = ""): Result => ({ code: 0, stdout, stderr: "" });
const item = (id: string, state: "ready" | "missing") => ({ id, name: id, state }) as never;

test("each step of the newcomer path is written once, in order, with its time", async () => {
  const dir = mkdtempSync(join(tmpdir(), "newcomer-"));
  try {
    const file = join(dir, "newcomer-times.jsonl");
    let clock = Date.parse("2026-01-01T10:00:00Z");
    const record = recorderOfTimes(file, () => (clock += 60_000));
    record("first-opening");
    recordPrerequisites(record, { ready: false, items: [item("git", "ready"), item("gh", "missing")], engines: [item("codex", "missing")], engine: "codex" });
    recordPrerequisites(record, { ready: true, items: [item("git", "ready"), item("gh", "ready")], engines: [item("codex", "ready")], engine: "codex" });
    record("demo-offered");
    await startTheDemo({
      record,
      create: async () => ({ state: "ready", project: "demo", repository: "me/demo", base: "main", reused: false, issue: { url: "u", opened: true } }) as never,
      open: async () => ({ state: "open" }) as never,
      serve: async () => ({ depots: ["me/demo"] }),
    });
    const labels = (names: string[]): Run => async (_, args) => (args[0] === "pr" ? ok(JSON.stringify(args.includes("MERGED") ? [] : [])) : ok(JSON.stringify({ labels: names.map((name) => ({ name })) })));
    for (const names of [["fire"], ["fire", "taken"], ["taken"]]) recordFollowed(record, await followTheDemo("me/demo", 1, labels(names)));
    recordFollowed(record, { state: "followed", step: "ready", pr: 2 });
    recordFollowed(record, { state: "followed", step: "merged" });
    record("add-project-opened");
    record("first-opening");
    const read = readTheTimes(file);
    assert.deepEqual(read.map(({ step }) => step), [...STEPS]);
    assert.equal(read[0]?.at, "2026-01-01T10:01:00.000Z");
    assert.deepEqual(read.map(({ seconds }) => seconds), STEPS.map((_, index) => index * 60));
    assert.equal(new Set(read.map(({ at }) => at)).size, STEPS.length);
    // A new run of the app picks the file up where it was: nothing is written twice.
    recorderOfTimes(file)("pr-merged");
    assert.equal(readTheTimes(file).length, STEPS.length);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
