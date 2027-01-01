// A computer whose station sleeps or loses its network pauses instead of failing (#6278): on 22 December the chef's Mac slept
// and lost its DNS from 23:31 UTC, and its kitchen counted that as failures (proofs stopped at their limit, passes left behind,
// a ticket parked after three tries, a false repair ticket). Here: the station's pauses, and the limits that do not count them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { afterAwake, awakeSince, SLEPT_MS, station, stationPauses } from "../src/supervision/station-pause.ts";
import { projectTurns, TURN_LIMIT_MS } from "../src/project-turn/project-turns.ts";

const MINUTE = 60_000, at = (ms: number) => new Date(ms).toISOString();

test("a round far later than its pace is a sleep: it is said, and a limit counts from the wake, none of the sleep (#6278)", async (t) => {
  const said = t.mock.method(console, "log", () => {});
  let clock = Date.parse("2026-12-22T23:00:00Z");
  const pauses = stationPauses(() => clock);
  pauses.reach = async () => true;
  assert.equal(await pauses.round(MINUTE), true);
  const started = clock; // a run starts, then the computer sleeps
  clock += MINUTE;
  assert.equal(await pauses.round(MINUTE), true);
  clock += MINUTE + SLEPT_MS;
  assert.equal(pauses.resumed(), 0, "a round late by its slack is no sleep");
  clock += 1;
  assert.equal(pauses.resumed(), clock, "past it, the pause under way counts before any round says it");
  clock += 8 * 60 * MINUTE;
  const woke = clock;
  assert.equal(await pauses.round(MINUTE), true, "after a sleep the station serves at once: its network is there");
  assert.deepEqual(said.mock.calls.map((call) => String(call.arguments[0]).replace(/^\S+ /, "")), [`kitchen: the station slept from ${at(started + 2 * MINUTE)} to ${at(woke)}: that time counts toward no limit, and what failed meanwhile is made again`]);
  assert.equal(pauses.resumed(), woke);
  for (let i = 0; i < 5; i++) clock += MINUTE, await pauses.round(MINUTE);
  assert.equal(awakeSince(started, clock, pauses.resumed), 5 * MINUTE, "the run's limit counts five minutes, not eight hours");
  assert.equal(await pauses.paused(started), true, "what failed across the sleep is undecided");
  assert.equal(await pauses.paused(woke + 1), false, "what fails after the wake counts again");
});

test("a lost network pauses the kitchen and is said once; when it is back the kitchen serves again, and what failed meanwhile is undecided (#6278)", async (t) => {
  const said = t.mock.method(console, "log", () => {});
  let clock = Date.parse("2026-12-22T23:30:00Z"), reached = true;
  const pauses = stationPauses(() => clock);
  pauses.reach = async () => reached;
  assert.equal(await pauses.round(MINUTE), true);
  const started = clock;
  clock += MINUTE;
  reached = false;
  const lost = clock;
  for (let i = 0; i < 3; i++, clock += MINUTE) assert.equal(await pauses.round(MINUTE), false, "no turn while the network is lost");
  assert.equal(pauses.resumed(), clock, "while it lasts, no time counts toward a limit");
  assert.equal(await pauses.paused(clock), true);
  reached = true;
  const back = clock;
  assert.equal(await pauses.round(MINUTE), true, "the network is back: the kitchen takes its turns again");
  assert.deepEqual(said.mock.calls.map((call) => String(call.arguments[0]).replace(/^\S+ /, "")), [
    "kitchen: the station has no network: its kitchen pauses, and nothing counts until it is back",
    `kitchen: the network is back, lost since ${at(lost)}: the kitchen takes its turns again, and what failed meanwhile is made again`,
  ]);
  assert.equal(await pauses.paused(started), true, "a run started before the loss and failed during it counts nothing");
  clock += MINUTE;
  assert.equal(await pauses.paused(back + 1), false, "a run started after it counts again");
});

test("a station whose resolver never found the code host is never paused for it, nor is a process that runs no rounds (#6278)", async (t) => {
  t.mock.method(console, "log", () => {});
  const never = stationPauses();
  never.reach = async () => false;
  assert.equal(await never.round(MINUTE), true, "the station's network may go through its gate: it serves as before");
  assert.equal(await never.paused(0), false);
  const quiet = stationPauses();
  quiet.reach = async () => assert.fail("a process that runs no rounds asks no resolver");
  assert.equal(await quiet.paused(0), false);
});

test("a turn is left behind after 30 minutes counted from the station's last wake, never during a sleep (#6278)", async () => {
  const lines: string[] = [];
  let clock = Date.parse("2026-12-22T23:00:00Z"), resumed = 0, turns = 0;
  const serve = projectTurns((project) => (line) => void lines.push(`${project}: ${line}`), () => clock, () => resumed);
  const round = () => serve([{ name: "one", turn: () => (turns++, new Promise<void>(() => {})) }]);
  round();
  clock += 8 * 60 * MINUTE;
  resumed = clock - MINUTE; // the computer woke a minute ago
  round();
  assert.deepEqual([turns, lines], [1, []], "eight hours asleep leave nothing behind");
  clock += TURN_LIMIT_MS - MINUTE;
  round();
  assert.equal(turns, 2, "thirty awake minutes do");
});

test("a time limit uses none of a lost network: it ends only once its time has passed since the network came back (#6278)", async (t) => {
  t.mock.method(console, "log", () => {});
  station.reach = async () => true;
  await station.round(MINUTE);
  let fired = 0, back = 0;
  afterAwake(60, () => (fired = Date.now()));
  station.reach = async () => false;
  await station.online();
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(fired, 0, "no time counts while the network is lost");
  station.reach = async () => true;
  await station.online();
  back = Date.now();
  while (fired === 0) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(fired - back >= 55, `the limit ended ${fired - back} ms after the network came back`);
});
