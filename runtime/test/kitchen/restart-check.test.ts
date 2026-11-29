// #4882 — the kitchen's working directory and binary exist while it runs; when one is gone it says why once and exits with
// RESTART_CODE, and what holds it (here a fake app) starts it again from the installed app. A kitchen a person stopped is not.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { RESTART_CODE, footingGuard, whyRestart } from "../../src/restart-check.ts";

const MAIN = join(import.meta.dirname, "../../src/kitchen/main.ts");
const windows = process.platform === "win32" ? "a Windows process cannot lose its working directory" : false;

// The fake app: starts the kitchen in `cwd`, the way station.ts does (its runtime folder), and reports how it ended.
function startKitchen(station: string, cwd: string, lines: string[]) {
  const child = spawn(process.execPath, [MAIN], { cwd, env: { ...process.env, BRIGADE_STATION_DIR: station, BRIGADE_KITCHEN_TURN_SECONDS: "0.05" }, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => lines.push(...String(chunk).split("\n").filter((line) => line !== "")));
  const ended = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => child.once("close", (code, signal) => resolve({ code, signal })));
  return { child, ended };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// A kitchen that never ends fails the test instead of hanging it.
const within = <T>(promise: Promise<T>, what: string) => Promise.race([promise, pause(3000).then(() => assert.fail(what))]) as Promise<T>;
const stop = (child: ChildProcess) => child.kill("SIGKILL");

test("the footing is read from the working directory and the binary", () => {
  const here = { cwd: () => "/app/runtime", binary: "/app/node", exists: () => true };
  assert.equal(whyRestart(here), null);
  assert.match(whyRestart({ ...here, exists: (path) => path !== "/app/runtime" }) ?? "", /working directory \/app\/runtime no longer exists/);
  assert.match(whyRestart({ ...here, cwd: () => { throw new Error("ENOENT"); } }) ?? "", /working directory no longer exists/);
  assert.match(whyRestart({ ...here, exists: (path) => path !== "/app/node" }) ?? "", /binary \/app\/node no longer exists/);
});

test("the guard runs nothing and logs once when the footing is gone", () => {
  const lines: string[] = [];
  const codes: number[] = [];
  const ran: string[] = [];
  const { guarded } = footingGuard((line) => lines.push(line), (code) => void codes.push(code), { cwd: () => "/gone", binary: "/b", exists: (path) => path !== "/gone" });
  const run = guarded((name: string) => ran.push(name));
  run("a");
  run("b");
  assert.deepEqual(codes, [RESTART_CODE]);
  assert.equal(lines.length, 1);
  assert.match(lines[0] as string, /restarting from the installed app: its working directory \/gone no longer exists/);
});

test("a kitchen whose working directory is deleted restarts from the installed app, saying why once", { skip: windows }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "brigade-4882-"));
  const station = join(dir, "station");
  const old = join(dir, "App-copy", "runtime");
  const installed = join(dir, "App", "runtime");
  mkdirSync(join(station, "kitchen"), { recursive: true });
  for (const folder of [old, installed]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(station, "kitchen", "projects"), "");
  const lines: string[] = [];
  const first = startKitchen(station, old, lines);
  try {
    await pause(300);
    rmSync(join(dir, "App-copy"), { recursive: true });
    const end = await within(first.ended, "the kitchen did not restart after its working directory was deleted");
    assert.equal(end.code, RESTART_CODE);
    const second = startKitchen(station, installed, lines);
    try {
      await pause(300);
      assert.equal(second.child.exitCode, null, "the restarted kitchen runs");
      assert.equal(lines.filter((line) => line.includes("restarting from the installed app")).length, 1, lines.join("\n"));
      assert.match(lines.join("\n"), /restarting from the installed app: its working directory/);
    } finally {
      stop(second.child);
    }
  } finally {
    stop(first.child);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a kitchen a person stopped does not ask to be restarted", { skip: windows }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "brigade-4882-"));
  const station = join(dir, "station");
  mkdirSync(join(station, "kitchen"), { recursive: true });
  writeFileSync(join(station, "kitchen", "projects"), "");
  const lines: string[] = [];
  const kitchen = startKitchen(station, dir, lines);
  try {
    await pause(300);
    kitchen.child.kill("SIGTERM");
    const end = await kitchen.ended;
    assert.notEqual(end.code, RESTART_CODE);
    assert.equal(lines.filter((line) => line.includes("restarting from the installed app")).length, 0);
  } finally {
    stop(kitchen.child);
    rmSync(dir, { recursive: true, force: true });
  }
});
