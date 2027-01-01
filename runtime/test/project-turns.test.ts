// One project never stalls the whole station (#6153): each project takes its turn on its own, so a slow turn (a proof waiting
// on its setup, a long GitHub read) never delays another project's, and the journal shows the other turns at their pace meanwhile.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { projectTurns, TURN_LIMIT_MS } from "../src/project-turn/project-turns.ts";
import { depotGit, ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, jusqua, repertoireTemporaire } from "./outils.ts";
import { posixOnly } from "./support/plateforme.ts";

const MAIN = join(import.meta.dirname, "../src/kitchen/main.ts");

test("a project whose turn still runs is skipped and says so; every other project takes its turns at once, each round, and says that a turn is late", async () => {
  const lines: string[] = [], turns = { slow: 0, fast: 0 };
  let clock = Date.parse("2026-12-21T19:37:19Z"), end = () => {};
  const serve = projectTurns((project) => (line) => void lines.push(`${project}: ${line}`), () => clock);
  const round = () => serve([
    { name: "slow", turn: () => (turns.slow++, new Promise<void>((resolve) => (end = resolve))) },
    { name: "fast", turn: async () => void turns.fast++ },
  ]);
  round();
  assert.deepEqual(turns, { slow: 1, fast: 1 }, "the fast project's turn starts without waiting for the slow one's");
  for (let minute = 1; minute <= 3; minute++) {
    clock += 60_000;
    await new Promise((resolve) => setImmediate(resolve));
    round();
  }
  assert.deepEqual(turns, { slow: 1, fast: 4 }, "a turn at each round for the fast project, none over the slow one's");
  assert.deepEqual(lines.filter((line) => line.startsWith("slow: ")), Array(3).fill("slow: turn still running since 2026-12-21T19:37:19.000Z: its next turn waits for it, the other projects take theirs"));
  assert.deepEqual(lines.filter((line) => line.startsWith("fast: ")), Array(3).fill("fast: turn taken at its usual pace, while slow (since 2026-12-21T19:37:19.000Z) is still in a turn"));
  // Once the slow turn ends, it takes its next turn, and nothing is said any more.
  end();
  await new Promise((resolve) => setImmediate(resolve));
  lines.length = 0;
  round();
  assert.deepEqual([turns, lines], [{ slow: 2, fast: 5 }, []]);
});

test("a lone project's long turn is skipped and nothing is said: no other turn goes on beside it", async () => {
  const lines: string[] = [];
  let turns = 0;
  const serve = projectTurns((project) => (line) => void lines.push(`${project}: ${line}`));
  const round = () => serve([{ name: "alone", turn: () => (turns++, new Promise<void>(() => {})) }]);
  for (let i = 0; i < 3; i++) { round(); await new Promise((resolve) => setImmediate(resolve)); }
  assert.deepEqual([turns, lines], [1, []]);
});

test("a turn that never ends is left behind after its limit: the project takes a new turn, and the old one ending late frees nothing of the new one (#6213)", async () => {
  const lines: string[] = [], ends: (() => void)[] = [];
  let clock = Date.parse("2026-12-22T08:00:00Z"), turns = 0;
  const serve = projectTurns((project) => (line) => void lines.push(`${project}: ${line}`), () => clock);
  const round = () => serve([{ name: "one", turn: () => (turns++, new Promise<void>((resolve) => ends.push(resolve))) }]);
  round();
  clock += TURN_LIMIT_MS - 1;
  round();
  assert.equal(turns, 1, "still within its limit");
  clock += 1;
  round();
  assert.equal(turns, 2, "past its limit a new turn starts");
  assert.deepEqual(lines, ["one: turn running since 2026-12-22T08:00:00.000Z never ended: left behind, the project takes a new turn"]);
  ends[0]?.(); // the stuck turn ends at last: the new one still runs
  await new Promise((resolve) => setImmediate(resolve));
  round();
  assert.equal(turns, 2, "the new turn is not run over");
});

test("a turn that throws is logged, and its project takes its next turn", async () => {
  const lines: string[] = [];
  let turns = 0;
  const serve = projectTurns((project) => (line) => void lines.push(`${project}: ${line}`));
  const round = () => serve([{ name: "one", turn: async () => { turns++; throw new Error("boom"); } }]);
  round();
  await new Promise((resolve) => setImmediate(resolve));
  round();
  assert.equal(turns, 2);
  assert.deepEqual(lines, ["one: turn failed — boom"]);
});

// The real station on two projects: `slow`'s GitHub never answers (as a proof waiting on its setup holds a turn), `fast`'s answers at once.
test("on the station, a project whose turn hangs on GitHub does not hold the other's turns, and the journal shows both (#6153)", { skip: posixOnly("the kitchen launches no agent on win32") }, async (t) => {
  const station = realpathSync.native(repertoireTemporaire(t));
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), "slow acme/slow v2\nfast acme/fast v2\n");
  for (const name of ["slow", "fast"]) cpSync(depotGit(t).clone, join(station, name, "depot"), { recursive: true });
  const gh = join(repertoireTemporaire(t), "gh");
  writeFileSync(gh, `#!/bin/sh\ncase "$*" in *acme/slow*) exec sleep 20;; esac\necho "no answer here" >&2\nexit 1\n`, { mode: 0o755 });
  const kitchen = spawn(process.execPath, [MAIN], { env: { ...ENV_GIT, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_GH_BIN: gh }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
  kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
  const count = (pattern: RegExp) => (said.match(new RegExp(pattern, "g")) ?? []).length;
  await jusqua(() => count(/ fast: turn failed — /) >= 3 && count(/ slow: turn still running since /) >= 2);
  assert.equal(count(/ slow: turn failed/), 0, said);
  assert.ok(count(/ fast: turn taken at its usual pace, while slow \(since [^)]+\) is still in a turn/) >= 2, said);
});
