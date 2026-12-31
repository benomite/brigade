// A state file left empty or cut (a full disk, a crash) is never read again as it is (#6402). The case replayed: on Dec 21
// the box's disk was full, two projects were left with an empty `no-ci.json`, and for four days, every minute, the kitchen
// failed to read it ("Unexpected end of JSON input", 11,121 log lines) while that watch did nothing.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/shared/index.ts";
import { listRuns, type Kind, type Run } from "../../src/kitchen/runs.ts";
import type { Issue } from "../../src/kitchen/decide.ts";
import type { Gestures } from "../../src/kitchen/gestures.ts";
import { readState, writeState } from "../../src/shared/read-json.ts";
import { ciTries } from "../../src/ci/ci-tries.ts";
import { lostShells } from "../../src/kitchen/lost-shell.ts";
import { managerRetries } from "../../src/kitchen/manager-retries.ts";
import { mainRerun } from "../../src/ci/main-rerun.ts";
import { redAgainstBase } from "../../src/ci/red-against-base.ts";
import { keptAnswers } from "../../src/kitchen/kept-answers.ts";
import { cookPlans } from "../../src/kitchen/cook-plan.ts";
import { applyManagerEnd } from "../../src/epics/split-replay.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";

// Each state file the kitchen reads as it opens or at a turn, in the project's state folder (`disk-alert.json` is the station's, one level up).
const EVERY_TURN = ["failing-steps.json", "no-ci.json", "stuck-ci.json", "proof-since.json", "supervisor.last", "epic-sync.json", "epic-stale.json", "kept/7.json", "../disk-alert.json"];
const BROKEN = { empty: "", cut: '{"heads":{"12":{"head":"ab' };

async function twoTurnsWith(content: string) {
  const { root, clone } = origin();
  const fake = fakeGh(), lines: string[] = [], state = join(root, "kitchen", "o-r");
  fake.add("A ticket", ["fire", "in-pass"]);
  for (const file of EVERY_TURN) mkdirSync(dirname(join(state, file)), { recursive: true }), writeFileSync(join(state, file), content);
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state, gh: fake.gh, git: gitCli({ ...ENV_GIT }, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: "true", args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await kitchen.turn();
  await kitchen.turn();
  return { lines, state };
}

for (const [name, content] of Object.entries(BROKEN)) {
  test(`with every state file a turn reads ${name}, the kitchen goes on, sets each aside with its date and says so in one line each, once (#6402)`, async () => {
    const { lines, state } = await twoTurnsWith(content);
    for (const file of EVERY_TURN) {
      const said = lines.filter((line) => line.startsWith(`the state file ${basename(dirname(join(state, file)))}/${basename(file)} could not be read`));
      assert.equal(said.length, 1, `${file}: ${said.length} lines instead of one\n${lines.join("\n")}`);
      assert.match(said[0] as string, /: set aside as \S+\.broken-\d{4}-\d\d-\d\dT[\d-]+Z, its state starts afresh$/);
      const aside = readdirSync(dirname(join(state, file))).filter((one) => one.startsWith(`${basename(file)}.broken-`));
      assert.equal(aside.length, 1, `${file} is set aside once`);
      assert.equal(readFileSync(join(dirname(join(state, file)), aside[0] as string), "utf8"), content, "what was set aside is the file as it was");
    }
    assert.ok(lines.includes("#1 taken"), "the turn reached its decision");
    // No step failed on them: each started afresh, and the files it writes again are whole.
    assert.deepEqual(lines.filter((line) => / — .*(JSON|Unexpected)/.test(line)), [], lines.join("\n"));
    assert.deepEqual(JSON.parse(readFileSync(join(state, "no-ci.json"), "utf8")), { heads: {}, checks: null });
    assert.equal(existsSync(join(state, "kept", "7.json")), false, "a kept delivery that cannot be read is no delivery");
  });
}

// The state files read on an event (a red CI, a cook that lost its shell, a manager's end, a red main, a red base, a run's
// own files): each is read twice by the code that reads it, as two turns would.
const noop = async () => {}, said = async () => ""; // a gesture, and a comment (its id)
const issue = { number: 5, title: "A ticket", labels: [], body: "" } as unknown as Issue;
const ON_EVENT: Array<{ file: string; read: (file: string, log: (line: string) => void) => Promise<unknown> }> = [
  { file: "ci-tries.json", read: (file, log) => ciTries({ file, waitFile: file, now: () => 0, act: { labels: noop, comment: said, failedJobs: async () => [], failedLogs: async () => [], rerunFailed: noop } as unknown as Gestures, log })(issue, { number: 9, issue: 5, head: "abc", checks: "failure", failing: [], conflicting: false }, "red", async () => "", noop) },
  { file: "lost-shell.json", read: async (file, log) => lostShells({ file, act: { labels: noop, comment: said }, log }).ran(5) },
  { file: "manager-retries.json", read: (file, log) => managerRetries({ file, act: { labels: noop, comment: said }, log })([5], [5], "") },
  { file: "main-reruns.json", read: (file, log) => mainRerun({ file, head: async () => "abc", waitedFor: async () => false, act: { runs: async () => [], rerunFailed: noop }, log })() },
  { file: "base-waits.json", read: (file, log) => redAgainstBase({ act: { failedLogs: async () => [], comment: said } as unknown as Gestures, state: dirname(file), base: "main", now: () => 0, baseFor: () => "main", mergeIn: noop, log })(issue, { number: 9, issue: 5, checks: "failure", failing: [], conflicting: false }) },
  { file: "pass-5/gestures.json", read: async (file, log) => keptAnswers({ act: {} as Gestures, log }).held({ dir: dirname(file) } as Run) },
  { file: "cook-5/plan.json", read: (file, log) => cookPlans({ act: { writeNote: async () => 1 }, mask: (text) => text, log })([{ kind: "cook", issue: 5, dir: dirname(file) } as Run]) },
  { file: "manager/applied.json", read: (file, log) => applyManagerEnd({ dir: dirname(file), kind: "manager", result: "" }, { apply: async () => new Set(), onTemporary: async () => new Set(), managerRetry: noop, issues: new Map(), log }) },
];
const PLAN = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "PLAN:\n- [>] one\n- [ ] two" }] } });

for (const { file, read } of ON_EVENT) {
  for (const [name, content] of Object.entries(BROKEN)) {
    test(`${file} ${name}: the code that reads it goes on, sets it aside and says so once (#6402)`, async () => {
      const path = join(mkdtempSync(join(tmpdir(), "state-")), file), lines: string[] = [];
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
      writeFileSync(join(dirname(path), "stream.jsonl"), `${PLAN}\n`);
      await read(path, (line) => lines.push(line));
      await read(path, (line) => lines.push(line));
      const said = lines.filter((line) => line.startsWith(`the state file ${basename(dirname(path))}/${basename(path)} could not be read`));
      assert.equal(said.length, 1, lines.join("\n"));
      assert.equal(readdirSync(dirname(path)).filter((one) => one.startsWith(`${basename(path)}.broken-`)).length, 1);
    });
  }
}

// A run's `meta.json` is read at every turn: one that cannot be read puts its run away in `done/`, the broken file set aside
// there with its date, said once; the kitchen goes on with no such run.
for (const [name, content] of Object.entries(BROKEN)) {
  test(`a run's meta.json ${name}: its run is put away in done/ with the file set aside, said once, and the runs are listed (#6402)`, () => {
    const state = mkdtempSync(join(tmpdir(), "state-")), runs = join(state, "runs"), lines: string[] = [];
    mkdirSync(join(runs, "cook-5"), { recursive: true });
    writeFileSync(join(runs, "cook-5", "meta.json"), content);
    for (let turn = 0; turn < 2; turn++) assert.deepEqual(listRuns(runs, (line) => lines.push(line)), { running: [], finished: [] });
    assert.equal(lines.length, 1, lines.join("\n"));
    assert.match(lines[0] as string, /^the state file cook-5\/meta\.json could not be read \(.+\): set aside as meta\.json\.broken-\d{4}-\d\d-\d\dT[\d-]+Z, its state starts afresh$/);
    assert.deepEqual(readdirSync(runs), []);
    const [put] = readdirSync(join(state, "done")), aside = readdirSync(join(state, "done", put as string));
    assert.match(put as string, /^\d+-cook-5$/);
    assert.equal(aside.length, 1);
    assert.equal(readFileSync(join(state, "done", put as string, aside[0] as string), "utf8"), content, "what was set aside is the file as it was");
  });
}

test("a state file that cannot even be set aside is said once, and read as missing (#6402)", { skip: process.platform === "win32" || process.getuid?.() === 0 }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "state-")), file = join(dir, "no-ci.json"), lines: string[] = [];
  writeFileSync(file, "");
  chmodSync(dir, 0o555);
  t.after(() => chmodSync(dir, 0o755));
  for (let turn = 0; turn < 3; turn++) assert.deepEqual(readState(file, { fresh: true }, (line) => lines.push(line)), { fresh: true });
  assert.equal(lines.length, 1, lines.join("\n"));
  assert.match(lines[0] as string, /could not be read \(Unexpected end of JSON input\): it could not be set aside, its state starts afresh$/);
});

test("a state file written on a full disk is left whole as it was, with nothing beside it (#6402)", { skip: process.platform !== "linux" }, () => {
  const dir = mkdtempSync(join(tmpdir(), "state-")), file = join(dir, "no-ci.json");
  writeState(file, { heads: {}, checks: { pr: 3, at: 1 } });
  symlinkSync("/dev/full", `${file}.${process.pid}.tmp`); // where the new file is written first: every write there fails with ENOSPC
  assert.throws(() => writeState(file, { heads: { 12: { head: "abc", at: 2 } }, checks: null }), /ENOSPC/);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { heads: {}, checks: { pr: 3, at: 1 } });
  assert.deepEqual(readdirSync(dir), ["no-ci.json"]);
});

// Every module that keeps a state of the kitchen writes it through `writeState` and reads it through `readState`: a plain
// write leaves half a file on a full disk, and a plain read fails on it every turn. In runs.ts, only the relay's own files
// (`relay.json`, `end.json`) are read as it writes them; a run's `meta.json` is read through readState.
const STATE_MODULES = ["supervision/failing-steps.ts", "ci/no-ci.ts", "ci/stuck-ci.ts", "ci/ci-tries.ts", "kitchen/lost-shell.ts", "kitchen/manager-retries.ts", "ci/main-rerun.ts", "epics/epic-sync.ts", "ci/red-against-base.ts", "repositories/kept-deliveries.ts", "kitchen/kept-answers.ts", "kitchen/cook-plan.ts", "epics/split-replay.ts", "kitchen/kitchen.ts", "kitchen/runs.ts"];
test("the kitchen's state files are written whole and read through readState (#6402)", () => {
  for (const module of STATE_MODULES) {
    const source = readFileSync(join(import.meta.dirname, "../../src", module), "utf8");
    assert.doesNotMatch(source, /\bwriteFileSync\(/, `${module} writes a file with writeFileSync: write a state file with writeState (runtime/src/shared/read-json.ts), aside then renamed`);
    if (module === "kitchen/runs.ts") assert.match(source, /readState<RunMeta \| null>\(files\(dir\)\.meta, null, log\)/, "runs.ts reads a run's meta.json with readState, which sets a broken one aside");
    else assert.doesNotMatch(source, /JSON\.parse\(readFileSync|\breadJson\b/, `${module} reads a state file with JSON.parse or readJson: read it with readState (runtime/src/shared/read-json.ts), which sets a broken one aside`);
  }
});
