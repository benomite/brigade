// #4882 — the kitchen's working directory and binary exist while it runs; when one is gone it says why once and exits with
// RESTART_CODE, and what holds it (here a fake app) starts it again from the installed app. A kitchen a person stopped is not.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { holdStationLocale } from "../../../app/src/workstation/station.ts";
import { RESTART_CODE, footingGuard, whyRestart } from "../../src/shared/restart-check.ts";

const MAIN = join(import.meta.dirname, "../../src/kitchen/main.ts");
const ENV = { ...process.env, BRIGADE_KITCHEN_TURN_SECONDS: "0.05" };
const windows = process.platform === "win32" ? "a Windows process cannot lose its working directory" : false;

// A fake app bundle: its runtime folder holds `src`, a link to the real runtime's, so the real kitchen runs with the bundle's
// runtime folder as its working directory — as the app starts it (workstation/station.ts).
function fakeApp(dir: string, name: string) {
  const runtime = join(dir, name, "runtime");
  mkdirSync(runtime, { recursive: true });
  symlinkSync(join(import.meta.dirname, "../../src"), join(runtime, "src"));
  return { bundle: join(dir, name), principal: join(runtime, "src", "kitchen", "main.ts") };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
// A kitchen that never ends fails the test instead of hanging it.
const within = <T>(promise: Promise<T>, what: string) => Promise.race([promise, pause(3000).then(() => assert.fail(what))]) as Promise<T>;

test("the footing is read from the real directory and the real binary, not from their paths", () => {
  const ids: Record<string, string> = { "/app/runtime": "d:1", "/app/node": "b:1" };
  const here = { cwd: () => "/app/runtime", binary: "/app/node", identity: (path: string) => ids[path] ?? assert.fail(`unexpected ${path}`), cwdNow: () => "d:1", binaryNow: () => "b:1" };
  assert.equal(whyRestart(here), null);
  assert.match(whyRestart({ ...here, identity: (path) => { if (path === "/app/runtime") throw new Error("ENOENT"); return "b:1"; } }) ?? "", /working directory \/app\/runtime no longer exists/);
  // The path exists, but it is another directory than the one the process stands in: the update renamed the old one away.
  assert.match(whyRestart({ ...here, cwdNow: () => "d:2" }) ?? "", /working directory \/app\/runtime no longer exists/);
  assert.match(whyRestart({ ...here, cwd: () => { throw new Error("ENOENT"); } }) ?? "", /working directory no longer exists/);
  assert.match(whyRestart({ ...here, binaryNow: () => "b:2" }) ?? "", /binary \/app\/node no longer exists/);
  assert.match(whyRestart({ ...here, binaryNow: () => { throw new Error("removed"); } }) ?? "", /binary \/app\/node no longer exists/);
});

test("the guard runs nothing and logs once when the footing is gone", () => {
  const lines: string[] = [];
  const codes: number[] = [];
  const ran: string[] = [];
  const { guarded } = footingGuard((line) => lines.push(line), (code) => void codes.push(code), { cwd: () => "/gone", binary: "/b", identity: (path) => { if (path === "/gone") throw new Error("ENOENT"); return "x"; }, cwdNow: () => "x", binaryNow: () => "x" });
  const run = guarded((name: string) => ran.push(name));
  run("a");
  run("b");
  assert.deepEqual(codes, [RESTART_CODE]);
  assert.equal(lines.length, 1);
  assert.match(lines[0] as string, /restarting from the installed app: its working directory \/gone no longer exists/);
});

test("the app relaunches a kitchen whose working directory is deleted from the installed app, and the log says why once", { skip: windows }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "brigade-4882-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const station = join(dir, "station");
  mkdirSync(join(station, "kitchen"), { recursive: true });
  writeFileSync(join(station, "kitchen", "projects"), "");
  const old = fakeApp(dir, "App-copy");
  const installed = fakeApp(dir, "App");
  const lines: string[] = [];
  const resolved: string[] = [];
  const app = holdStationLocale({
    node: process.execPath,
    principal: old.principal,
    racine: station,
    env: ENV,
    dire: (line) => lines.push(line),
    appairer: () => assert.fail("the kitchen does not pair"),
    relanceMs: 20,
    // The installed app, read again when the kitchen asks to restart.
    installee: () => (resolved.push(installed.principal), installed.principal),
  });
  t.after(() => app.arreter());
  await pause(500);
  assert.deepEqual(resolved, []);
  rmSync(old.bundle, { recursive: true });
  await within(new Promise<void>((resolve) => { const poll = setInterval(() => resolved.length > 0 && (clearInterval(poll), resolve()), 20); }), "the app did not relaunch the kitchen after its working directory was deleted");
  await pause(500);
  const said = lines.join("\n");
  assert.deepEqual(resolved, [installed.principal], said);
  assert.equal(app.tourne(), true, said);
  assert.equal(lines.filter((line) => line.includes("kitchen: restarting from the installed app")).length, 1, said);
  assert.match(said, /kitchen: restarting from the installed app: its working directory .*App-copy.*no longer exists/);
  assert.match(said, new RegExp(`relaunched from ${installed.principal.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  await app.arreter();
  assert.equal(app.etat(), "arretee");
});

test("the app relaunches a kitchen whose app was renamed away and replaced at the same path, though the old path exists again", { skip: windows }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "brigade-4898-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const station = join(dir, "station");
  mkdirSync(join(station, "kitchen"), { recursive: true });
  writeFileSync(join(station, "kitchen", "projects"), "");
  const app = fakeApp(dir, "App");
  const lines: string[] = [];
  const resolved: string[] = [];
  const holder = holdStationLocale({
    node: process.execPath,
    principal: app.principal,
    racine: station,
    env: ENV,
    dire: (line) => lines.push(line),
    appairer: () => assert.fail("the kitchen does not pair"),
    relanceMs: 20,
    installee: () => (resolved.push(app.principal), app.principal),
  });
  t.after(() => holder.arreter());
  await pause(500);
  assert.deepEqual(resolved, []);
  // The update: rename the running copy aside, put the new app where it was. The old copy is not deleted.
  renameSync(app.bundle, join(dir, "App-old"));
  fakeApp(dir, "App");
  await within(new Promise<void>((resolve) => { const poll = setInterval(() => resolved.length > 0 && (clearInterval(poll), resolve()), 20); }), "the app did not relaunch the kitchen after its app was renamed and replaced");
  const said = lines.join("\n");
  assert.match(said, /kitchen: restarting from the installed app: its working directory .* no longer exists/);
  await holder.arreter();
});

test("a kitchen a person stopped does not ask to be restarted", { skip: windows }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "brigade-4882-"));
  const station = join(dir, "station");
  mkdirSync(join(station, "kitchen"), { recursive: true });
  writeFileSync(join(station, "kitchen", "projects"), "");
  const lines: string[] = [];
  const child = spawn(process.execPath, [MAIN], { cwd: dir, env: { ...ENV, BRIGADE_STATION_DIR: station }, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => lines.push(String(chunk)));
  const ended = new Promise<number | null>((resolve) => child.once("close", (code) => resolve(code)));
  try {
    await pause(300);
    child.kill("SIGTERM");
    assert.notEqual(await within(ended, "the kitchen did not stop"), RESTART_CODE);
    assert.equal(lines.filter((line) => line.includes("restarting from the installed app")).length, 0);
  } finally {
    child.kill("SIGKILL");
    rmSync(dir, { recursive: true, force: true });
  }
});
