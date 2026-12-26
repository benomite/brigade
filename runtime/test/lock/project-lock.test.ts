// Every station takes its projects' lock if it has never existed, and reports it (#5149): in its log when it changes, and
// in `en-service`. In this first release nothing is enforced: every project's turn runs, whatever its lock says — held by
// another station, refused by the repository, or unknown because the station's ID has a problem.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { LOCK_REF, markOf, STOPPED, moveLock } from "../../src/lock/lock.ts";
import { projectLock, type LockState } from "../../src/lock/project-lock.ts";
import { StationIdProblem, stationId } from "../../src/lock/station-id.ts";
import { annoncerEnService, lireEnService } from "../../src/mise-a-jour/en-service.ts";
import { gitCli, type Git } from "../../src/shared/worktree-git.ts";
import { depotGit, ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, fauxGh, git, jusqua, repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

const A = "a".repeat(32), B = "b".repeat(32);
const MAIN = join(import.meta.dirname, "../../src/kitchen/main.ts");
const NOT_ENFORCED = "this station still cooks (not enforced yet)";
const onOrigin = (origin: string) => git(origin, "for-each-ref", "--format=%(objectname) %(refname)", "refs/brigade/");

// The kitchen's git on a clone, with the commands it ran.
function watchedGit(clone: string) {
  const real = gitCli(ENV_GIT, clone), ran: string[] = [];
  const watched: Git = (cwd, args, input) => (ran.push(args[0] ?? ""), real(cwd, args, input));
  return { git: watched, ran };
}

const refusing = (origin: string) => {
  mkdirSync(join(origin, "hooks"), { recursive: true });
  writeFileSync(join(origin, "hooks", "pre-receive"), `#!/bin/sh\necho "refs/brigade/ is not allowed here" >&2\nexit 1\n`, { mode: 0o755 });
};

test("a station takes a free lock once, and keeps it after a restart", async (t) => {
  const { origine: origin, clone } = depotGit(t);
  const said: string[] = [];
  const first = watchedGit(clone);
  const lock = projectLock({ git: first.git, clone, id: () => A, log: (line) => void said.push(line) });
  assert.equal(lock.last(), null, "nothing is known before the first check");
  assert.deepEqual(await lock.check(), { state: "held" });
  assert.deepEqual(await lock.check(), { state: "held" });
  assert.deepEqual(lock.last(), { state: "held" });
  assert.equal(onOrigin(origin), `${markOf(A)} ${LOCK_REF}`);
  assert.equal(first.ran.filter((command) => command === "push").length, 1, first.ran.join(" "));
  // After a restart: the lock is read, never pushed again.
  const again = watchedGit(clone);
  const restarted = projectLock({ git: again.git, clone, id: () => A, log: (line) => void said.push(line) });
  assert.deepEqual(await restarted.check(), { state: "held" });
  assert.deepEqual(again.ran, ["ls-remote"]);
  assert.deepEqual(said, ["the lock is held by this station", "the lock is held by this station"], "once per start, then only when it changes");
});

test("a lock held by another station, or stopped, is never taken, and each change is logged once", async (t) => {
  const { origine: origin, clone } = depotGit(t);
  const said: string[] = [];
  const { git: kitchenGit, ran } = watchedGit(clone);
  assert.equal(await moveLock(kitchenGit, clone, null, B), "moved");
  ran.length = 0;
  const lock = projectLock({ git: kitchenGit, clone, id: () => A, log: (line) => void said.push(line) });
  assert.deepEqual(await lock.check(), { state: "elsewhere" });
  assert.deepEqual(await lock.check(), { state: "elsewhere" });
  assert.deepEqual(ran, ["ls-remote", "ls-remote"], "nothing is pushed");
  assert.equal(await moveLock(kitchenGit, clone, markOf(B), STOPPED), "moved");
  assert.deepEqual(await lock.check(), { state: "stopped" });
  assert.equal(onOrigin(origin), `${markOf(STOPPED)} ${LOCK_REF}`, "a stopped project is not taken either");
  assert.deepEqual(said, [`the lock is held by another station; ${NOT_ENFORCED}`, `the lock says the project is stopped; ${NOT_ENFORCED}`]);
});

test("a lock that cannot be read is unknown, never taken for a free one, and check never throws", async (t) => {
  const { origine: origin, clone } = depotGit(t);
  const said: string[] = [];
  git(clone, "remote", "set-url", "origin", join(repertoireTemporaire(t), "gone.git").replaceAll("\\", "/"));
  const { git: kitchenGit, ran } = watchedGit(clone);
  const lock = projectLock({ git: kitchenGit, clone, id: () => A, log: (line) => void said.push(line) });
  for (let turn = 0; turn < 3; turn++) {
    const state = await lock.check();
    assert.equal(state.state, "unknown");
    assert.match((state as { reason: string }).reason, /^git ls-remote: /);
  }
  assert.ok(!ran.includes("push"), ran.join(" "));
  assert.equal(said.length, 1, said.join("\n"));
  assert.match(said[0] as string, new RegExp(`^the lock is unknown: git ls-remote: .*; ${NOT_ENFORCED.replace(/[()]/g, "\\$&")}$`));
  assert.equal(onOrigin(origin), "");
  // Even a git that throws before it starts.
  const broken = projectLock({ git: () => { throw new Error("no git"); }, clone, id: () => A, log: () => {} });
  assert.deepEqual(await broken.check(), { state: "unknown", reason: "no git" });
});

test("a repository that refuses the reference is unknown, and logged once", { skip: posixOnly("the hook is a shell script") }, async (t) => {
  const { origine: origin, clone } = depotGit(t);
  refusing(origin);
  const said: string[] = [];
  const lock = projectLock({ git: gitCli(ENV_GIT, clone), clone, id: () => A, log: (line) => void said.push(line) });
  for (let turn = 0; turn < 3; turn++) assert.equal((await lock.check()).state, "unknown");
  assert.equal(said.length, 1, said.join("\n"));
  assert.match(said[0] as string, /^the lock is unknown: git push: .*pre-receive hook declined.*; this station still cooks \(not enforced yet\)$/);
  assert.equal(onOrigin(origin), "");
});

test("a problem with the station's ID is unknown, and no lock moves", async (t) => {
  const { origine: origin, clone } = depotGit(t);
  const said: string[] = [];
  const { git: kitchenGit, ran } = watchedGit(clone);
  const station = repertoireTemporaire(t);
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "station-id.json"), "not json");
  const lock = projectLock({ git: kitchenGit, clone, id: () => stationId(station, () => "m1"), log: (line) => void said.push(line) });
  const state = await lock.check();
  assert.equal(state.state, "unknown");
  assert.match((state as { reason: string }).reason, /^the station's ID is unusable — .*station-id\.json is not valid JSON$/);
  assert.throws(() => stationId(station, () => "m1"), StationIdProblem);
  assert.deepEqual(ran, [], "no git runs: no lock is read nor moved");
  assert.equal(onOrigin(origin), "");
  assert.equal(said.length, 1);
});

// The older reader of `en-service`: lireEnService as it was before `locks` (#5149), word for word but its causes.
function olderReader(root: string) {
  const lu = JSON.parse(readFileSync(join(root, "en-service"), "utf8")) as Record<string, unknown>;
  if (typeof lu.version !== "string" || typeof lu.pid !== "number" || typeof lu.depuis !== "string" || !Array.isArray(lu.servis)) return null;
  const refuses = typeof lu.refuses === "object" && lu.refuses !== null ? lu.refuses : {};
  return { version: lu.version.slice(0, 100), pid: lu.pid, depuis: lu.depuis, servis: lu.servis.filter((nom): nom is string => typeof nom === "string"), refuses: Object.fromEntries(Object.entries(refuses).flatMap(([nom, motif]) => (typeof motif === "string" ? [[nom, motif.slice(0, 200)]] : []))) };
}

test("en-service reports each project's lock; a file from an older version still reads", (t) => {
  const root = repertoireTemporaire(t);
  const locks: Record<string, LockState["state"]> = { one: "held", other: "elsewhere", third: "stopped", fourth: "unknown" };
  const stop = annoncerEnService(root, () => ({ servis: ["one", "other", "third", "fourth"], refuses: {}, locks }), { version: "1.2.0", pid: 4242, maintenant: () => new Date("2026-12-01T10:00:00.000Z"), intervalleMs: 60_000 });
  t.after(stop);
  const base = { version: "1.2.0", pid: 4242, depuis: "2026-12-01T10:00:00.000Z", servis: ["fourth", "one", "other", "third"], refuses: {} };
  assert.deepEqual(lireEnService(root), { ...base, locks });
  assert.deepEqual(olderReader(root), base, "an older reader still reads the file, and ignores the locks");
  assert.ok(!readFileSync(join(root, "en-service"), "utf8").includes("reason"), "the private reason stays in the log");
  // A file from an older station: no locks, read as absent.
  writeFileSync(join(root, "en-service"), JSON.stringify(base));
  assert.deepEqual(lireEnService(root), base);
  // An invalid value reads as absent too; an unknown state is left out.
  for (const value of [null, "held", ["held"], 3]) {
    writeFileSync(join(root, "en-service"), JSON.stringify({ ...base, locks: value }));
    assert.deepEqual(lireEnService(root), base, JSON.stringify(value));
  }
  writeFileSync(join(root, "en-service"), JSON.stringify({ ...base, locks: { one: "held", other: "mine", third: 1 } }));
  assert.deepEqual(lireEnService(root), { ...base, locks: { one: "held" } });
});

// A station with the given projects, each a copy of its clone at `<station>/<name>/depot`, run by the real kitchen.
function kitchenOn(t: TestContext, projects: Record<string, string>, setup: (station: string) => void = () => {}) {
  const station = realpathSync.native(repertoireTemporaire(t));
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), Object.keys(projects).map((name) => `${name} acme/${name} v2\n`).join(""));
  for (const [name, clone] of Object.entries(projects)) cpSync(clone, join(station, name, "depot"), { recursive: true });
  setup(station);
  const gh = fauxGh(t);
  const kitchen = spawn(process.execPath, [MAIN], { env: { ...ENV_GIT, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_GH_BIN: gh.bin }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
  kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
  return {
    station,
    said: () => said,
    // The project's turns that ran: each reaches GitHub, whose fake answers nothing.
    turns: (name: string) => (said.match(new RegExp(`\\b${name}: turn failed — gh `, "g")) ?? []).length,
    lockLines: (name: string) => said.split("\n").filter((line) => line.includes(` ${name}: the lock `)).map((line) => line.slice(line.indexOf(`${name}: `) + name.length + 2)),
    locks: () => lireEnService(station)?.locks,
  };
}

test("two stations on one project: one holds the lock, and both still cook in part A", { skip: posixOnly("the kitchen launches no agent on win32") }, async (t) => {
  const { origine: origin, clone } = depotGit(t);
  const first = kitchenOn(t, { one: clone }), second = kitchenOn(t, { one: clone });
  await jusqua(() => first.turns("one") >= 2 && second.turns("one") >= 2 && first.locks() !== undefined && second.locks() !== undefined);
  const lines = [first.lockLines("one"), second.lockLines("one")];
  assert.deepEqual(lines.map((one) => one.length), [1, 1], `${first.said()}\n${second.said()}`);
  assert.deepEqual(lines.flat().sort(), ["the lock is held by another station; this station still cooks (not enforced yet)", "the lock is held by this station"]);
  const holder = lines[0]?.[0] === "the lock is held by this station" ? first : second, other = holder === first ? second : first;
  assert.deepEqual(holder.locks(), { one: "held" });
  assert.deepEqual(other.locks(), { one: "elsewhere" });
  assert.equal(onOrigin(origin), `${markOf(stationId(holder.station))} ${LOCK_REF}`);
});

test("a repository that refuses the reference still cooks in part A, and is reported as unknown", { skip: posixOnly("the kitchen launches no agent on win32") }, async (t) => {
  const refused = depotGit(t), free = depotGit(t);
  refusing(refused.origine);
  const kitchen = kitchenOn(t, { one: refused.clone, other: free.clone });
  await jusqua(() => kitchen.turns("one") >= 3 && kitchen.turns("other") >= 3 && kitchen.locks()?.one !== undefined);
  assert.deepEqual(kitchen.lockLines("one"), [kitchen.lockLines("one")[0]], kitchen.said());
  assert.match(kitchen.lockLines("one")[0] as string, /^the lock is unknown: git push: .*pre-receive hook declined.*; this station still cooks \(not enforced yet\)$/);
  assert.deepEqual(kitchen.lockLines("other"), ["the lock is held by this station"]);
  assert.deepEqual(kitchen.locks(), { one: "unknown", other: "held" });
  assert.ok(!readFileSync(join(kitchen.station, "en-service"), "utf8").includes("pre-receive"), "the reason is only in the log");
  assert.equal(onOrigin(refused.origine), "");
});

test("a station with a problem with its ID still cooks every project in part A, and moves no lock", { skip: posixOnly("the kitchen launches no agent on win32") }, async (t) => {
  const { origine: origin, clone } = depotGit(t);
  const kitchen = kitchenOn(t, { one: clone }, (station) => writeFileSync(join(station, "kitchen", "station-id.json"), "not json"));
  await jusqua(() => kitchen.turns("one") >= 3 && kitchen.locks() !== undefined);
  assert.equal(kitchen.lockLines("one").length, 1, kitchen.said());
  assert.match(kitchen.lockLines("one")[0] as string, /^the lock is unknown: the station's ID is unusable — .*station-id\.json is not valid JSON; this station still cooks \(not enforced yet\)$/);
  assert.deepEqual(kitchen.locks(), { one: "unknown" });
  assert.equal(onOrigin(origin), "");
});
