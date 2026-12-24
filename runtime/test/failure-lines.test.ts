// The lines of a failed CI log a cook is given (#5088): the tail, and every failure the tail leaves out, with its lines.
import assert from "node:assert/strict";
import { test } from "node:test";
import { failureBlocks, failureLines } from "../src/failure-lines.ts";
import { gestures } from "../src/kitchen/github.ts";

const STAMP = "2026-12-01T10:40:23.1234567Z ";
const GUARD = [
  "✖ garde de durée (#2129) : aucun test ne dure plus de 2 s",
  "  - test/kitchen/kitchen.test.ts : le test « a pass that ends while the CI's workflow still runs does not merge: the PR waits for the next pass, once the workflow is over (#4589) » dure 12733 ms, la limite est 2000 ms",
];
const passed = (n: number) => Array.from({ length: n }, (_, i) => `✔ a test that passed ${i} (1.2ms)`);

test("the duration guard's lines, before a tail of tests that passed, reach the cook with the slow test and the limit (#5088)", () => {
  const log = [...passed(10), ...GUARD, "", ...passed(60), "##[error]Process completed with exit code 1."].map((line) => `${STAMP}${line}`);
  const lines = failureLines(log, 40).split("\n");
  assert.deepEqual(lines.slice(0, 3), [...GUARD.map((line) => `${STAMP}${line}`), "…"]);
  assert.equal(lines.length, 3 + 40);
  assert.equal(lines.at(-1), `${STAMP}##[error]Process completed with exit code 1.`);
});

test("other failures after the tests passed are kept too: a gates FAIL, a TAP not ok, an error line; a short log is given whole (#5088)", () => {
  const log = ["ℹ pass 349", "ℹ fail 0", "FAIL  contrôle de types", "  src/a.ts(3,1): error TS2322", "not ok 1 - the hang guard", "##[error]The step timed out", "  after 10 minutes", "fine", ...passed(50)];
  const lines = failureLines(log, 40).split("\n");
  assert.deepEqual(lines.slice(0, 6), ["FAIL  contrôle de types", "  src/a.ts(3,1): error TS2322", "not ok 1 - the hang guard", "##[error]The step timed out", "  after 10 minutes", "…"]);
  assert.equal(failureLines(["a", "✖ b (1ms)"], 40), "a\n✖ b (1ms)");
  assert.equal(failureLines(log, Infinity), log.join("\n"));
});

test("a line too long keeps its start and its end, where the guard writes the duration and the limit (#5088)", () => {
  const long = `  - test/x.test.ts : le test « ${"very long name ".repeat(40)} » dure 3010 ms, la limite est 2000 ms`;
  const [kept] = failureLines([long], 40).split("\n");
  assert.ok((kept ?? "").length <= 300);
  assert.match(kept ?? "", /^ {2}- test\/x\.test\.ts : le test « very long name/);
  assert.match(kept ?? "", /dure 3010 ms, la limite est 2000 ms$/);
});

test("failureBlocks keeps each failure with its more indented lines, and at most `follow` of them (#5088)", () => {
  const log = ["✔ ok", ...GUARD, "  - test/y.test.ts : le test « b » dure 2500 ms, la limite est 2000 ms", "✖ a failing test (3ms)", "  AssertionError", "    at x", "    at y", "    at z", "next"];
  assert.deepEqual(failureBlocks(log), [...GUARD, log[3], "✖ a failing test (3ms)", "  AssertionError", "    at x", "    at y", "    at z"]);
  assert.deepEqual(failureBlocks(log, 1), [GUARD[0], GUARD[1], "✖ a failing test (3ms)", "  AssertionError"]);
});

// #5083's job: its log refused (Forbidden), its annotations as GitHub gave them on 1 December 2026.
test("#5083 replayed: from the annotations of a job whose log is refused, the cook gets the duration guard's lines, not the warning (#5088)", async () => {
  const message = [...passed(30).flatMap((line) => [line, "warning: You appear to have cloned an empty repository."]), "ℹ tests 349", "ℹ pass 349", "ℹ fail 0", "", ...GUARD, ""].join("\n");
  const notes = [
    { path: ".github", start_line: 2, annotation_level: "warning", message: "Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24." },
    { path: ".github", start_line: 491, annotation_level: "failure", message: "Process completed with exit code 1." },
    { path: ".github", start_line: 450, annotation_level: "failure", message },
  ];
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/5085")) return JSON.stringify({ head: { sha: "2e31f21" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "tests runtime (1/1)", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/46628478463/job/142576810185" }] });
    if (args[0] === "run") throw new Error('failed to get run log: Get "https://productionresultssa12.blob.core.windows.net/…": Forbidden');
    if (path.includes("check-runs/142576810185/annotations")) return JSON.stringify(notes);
    throw new Error(`unexpected ${path}`);
  };
  const [job] = await gestures(gh, "o/r").failedLogs(5085);
  assert.equal(job?.name, "tests runtime (1/1)");
  assert.deepEqual(job?.log.split("\n").slice(-2), GUARD, job?.log);
  assert.doesNotMatch(job?.log ?? "", /Node\.js 20 is deprecated/);
});

test("a failing GUT test reaches the cook with its name and its assertion message, before a tail that passed (#6319)", () => {
  const failed = ["* test_shield_blocks", "    [Failed]:  [1] expected 3 to equal 5", "        at line 12", "* test_other"];
  const log = ["res://test/unit/test_a.gd", ...failed, ...passed(5), ...passed(60), "Failures: 1"];
  const lines = failureLines(log, 10).split("\n");
  assert.deepEqual(lines.slice(0, 4), [failed[0], failed[1], failed[2], "…"]);
  assert.equal(lines.at(-1), "Failures: 1");
});

test("a red `gates` job on a Godot project reaches the cook with its steps, the failing GUT test and its assertion (#6319)", async () => {
  const stamp = (text: string) => `gates\tRun GUT\t2026-12-23T14:10:00.0000000Z ${text}`;
  const out = ["res://test/unit/test_a.gd", "* test_shield_blocks", "    [Failed]:  [1] expected 3 to equal 5", "        at line 12", ...passed(200), "Failures: 1"].map(stamp).join("\n");
  const gh = async (args: string[]) => {
    const path = args.join(" ");
    if (path.includes("/pulls/6319")) return JSON.stringify({ head: { sha: "15d1c9a" } });
    if (path.includes("check-runs?per_page")) return JSON.stringify({ check_runs: [{ name: "gates", conclusion: "failure", html_url: "https://github.com/o/r/actions/runs/1/job/77" }] });
    if (path.includes("actions/jobs/77")) return JSON.stringify({ steps: [{ name: "Python unittests", conclusion: "success" }, { name: "Run GUT", conclusion: "failure" }] });
    if (args[0] === "run") return out;
    throw new Error(`unexpected ${path}`);
  };
  const [job] = await gestures(gh, "o/r").failedLogs(6319);
  assert.equal(job?.name, "gates");
  const lines = job?.log.split("\n") ?? [];
  assert.equal(lines[0], "steps: Python unittests success; Run GUT failure");
  assert.match(lines[1] ?? "", /test_shield_blocks/);
  assert.match(lines[2] ?? "", /\[Failed\]:  \[1\] expected 3 to equal 5/);
  assert.equal(lines.at(-1)?.replace(/^\S+ /, ""), "Failures: 1");
});

test("a Godot engine `ERROR:` that scrolled out of the tail reaches the cook with its location (#6325)", () => {
  const error = ["ERROR: Failed to load script \"res://test/unit/test_a.gd\" with error \"Parse error\".", "   at: load (modules/gdscript/gdscript.cpp:2900)"];
  const log = ["Godot Engine v4.3", ...error, ...passed(80), "Failures: 1"];
  const lines = failureLines(log, 10).split("\n");
  assert.deepEqual(lines.slice(0, 3), [...error, "…"]);
  assert.equal(lines.at(-1), "Failures: 1");
});

test("engine ERRORs a test raises on purpose do not crowd the failed GUT tests out of the cook's log (#6325)", () => {
  const noise = Array.from({ length: 30 }, (_, i) => [`ERROR: expected push_error ${i}`, "   at: push_error (core/variant.cpp:1)"]).flat();
  const failed = ["* test_shield_blocks", "    [Failed]:  [1] expected 3 to equal 5"];
  const log = [...noise.slice(0, 20), ...failed, ...noise.slice(20), ...passed(200), "Totals", "Failing Tests  1"];
  const text = failureLines(log, 150).split("\n").join("\n");
  assert.match(text, /\* test_shield_blocks\n.*\[Failed\]:  \[1\] expected 3 to equal 5/);
  assert.match(text, /ERROR: expected push_error 0/);
  assert.equal(text.split("\n").at(-1), "Failing Tests  1");
});
