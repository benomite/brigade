// Each station has its own random ID (#5148): kept across restarts and concurrent first starts, renewed for a folder copied
// to another computer, and never replaced when its file is unreadable. The kitchen reads it when it starts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { stationId, StationIdProblem } from "../../src/lock/station-id.ts";
import { ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, fauxGh, git, jusqua, repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

const MODULE = pathToFileURL(join(import.meta.dirname, "../../src/lock/station-id.ts")).href;
const MAIN = join(import.meta.dirname, "../../src/kitchen/main.ts");
const fileOf = (dir: string) => join(dir, "kitchen", "station-id.json");

test("a station keeps its ID", (t) => {
  const one = repertoireTemporaire(t), other = repertoireTemporaire(t);
  const id = stationId(one, () => "m1");
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(stationId(one, () => "m1"), id);
  assert.notEqual(stationId(other, () => "m1"), id);
  const written = JSON.parse(readFileSync(fileOf(one), "utf8")) as Record<string, unknown>;
  assert.deepEqual(Object.keys(written), ["format", "id", "machine"]);
  assert.equal(written.format, 1);
  assert.equal(written.id, id);
  assert.match(written.machine as string, /^[0-9a-f]{64}$/, "a fingerprint of the machine, never the machine's own ID");
  assert.deepEqual(readdirSync(join(one, "kitchen")), ["station-id.json"], "no temporary file is left");
  if (process.platform !== "win32") assert.equal(lstatSync(fileOf(one)).mode & 0o777, 0o600);
});

test("two first calls at once agree on one ID", async (t) => {
  // Each process waits for the same start file, then reads the ID: their first calls overlap.
  const child = `import { existsSync } from "node:fs"; import { stationId } from ${JSON.stringify(MODULE)}; process.stdout.write("ready\\n"); while (!existsSync(process.argv[2])) {} process.stdout.write(stationId(process.argv[1], () => "m1"));`;
  for (let round = 0; round < 3; round++) {
    const dir = repertoireTemporaire(t), go = join(dir, "go");
    const racers = Array.from({ length: 6 }, () => spawn(process.execPath, ["--input-type=module", "-e", child, dir, go], { stdio: ["ignore", "pipe", "inherit"] }));
    t.after(() => racers.forEach((racer) => racer.kill("SIGKILL")));
    const said = racers.map(() => "");
    racers.forEach((racer, n) => racer.stdout.on("data", (chunk: Buffer) => (said[n] += chunk.toString())));
    const ended = Promise.all(racers.map((racer) => new Promise((resolve) => racer.on("close", resolve))));
    await jusqua(() => said.every((text) => text.startsWith("ready\n")));
    writeFileSync(go, "");
    await ended;
    const ids = said.map((text) => text.slice("ready\n".length));
    assert.match(ids[0] as string, /^[0-9a-f]{32}$/);
    assert.deepEqual(new Set(ids), new Set([ids[0]]));
    assert.equal(stationId(dir, () => "m1"), ids[0]);
  }
});

test("an unreadable or invalid file is an error, never a new ID", (t) => {
  const cases: Array<[string, (path: string) => void, (path: string) => string]> = [
    ["broken JSON", (path) => writeFileSync(path, "{\"format\":1,"), (path) => readFileSync(path, "utf8")],
    ["an invalid ID", (path) => writeFileSync(path, JSON.stringify({ format: 1, id: "ABC", machine: null })), (path) => readFileSync(path, "utf8")],
    ["an unknown format", (path) => writeFileSync(path, JSON.stringify({ format: 2, id: "a".repeat(32), machine: null })), (path) => readFileSync(path, "utf8")],
    ["a folder", (path) => mkdirSync(path), (path) => `folder ${lstatSync(path).isDirectory()} ${readdirSync(path).length}`],
  ];
  if (process.platform !== "win32") {
    cases.push(["a link", (path) => { writeFileSync(`${path}.target`, JSON.stringify({ format: 1, id: "b".repeat(32), machine: null })); symlinkSync(`${path}.target`, path); }, (path) => `link ${lstatSync(path).isSymbolicLink()} ${readFileSync(`${path}.target`, "utf8")}`]);
  }
  for (const [what, make, look] of cases) {
    const dir = repertoireTemporaire(t);
    mkdirSync(join(dir, "kitchen"));
    make(fileOf(dir));
    const before = look(fileOf(dir));
    assert.throws(() => stationId(dir, () => "m1"), StationIdProblem, what);
    assert.throws(() => stationId(dir, () => "m2"), StationIdProblem, `${what}, on another machine`);
    assert.equal(look(fileOf(dir)), before, `${what}: the file is unchanged`);
  }
});

test("a folder copied to another computer gets a new ID", (t) => {
  // Long and distinctive, so they cannot show up by chance in a temporary folder path.
  const M1 = "machine-one-8f3a9c1d27b64e05", M2 = "machine-two-5d0e7b94a1c83f62";
  const dir = repertoireTemporaire(t);
  const idOnM1 = stationId(dir, () => M1);
  const old = readFileSync(fileOf(dir), "utf8");
  const said: string[] = [];
  t.mock.method(console, "error", (line: string) => void said.push(line));
  t.mock.method(console, "log", (line: string) => void said.push(line));
  const idOnM2 = stationId(dir, () => M2);
  assert.notEqual(idOnM2, idOnM1);
  assert.match(idOnM2, /^[0-9a-f]{32}$/);
  assert.equal(stationId(dir, () => M2), idOnM2, "the new ID stays");
  const copied = readdirSync(join(dir, "kitchen")).filter((name) => name !== "station-id.json");
  assert.equal(copied.length, 1);
  assert.match(copied[0] as string, /^station-id\.copied-[0-9T.Z-]+\.json$/);
  assert.equal(readFileSync(join(dir, "kitchen", copied[0] as string), "utf8"), old, "the old file is kept");
  assert.equal(said.length, 1, said.join("\n"));
  assert.match(said[0] as string, /the station folder came from another computer/);
  // What identifies the computer is never logged, nor its fingerprint.
  const fingerprints = [old, readFileSync(fileOf(dir), "utf8")].map((text) => (JSON.parse(text) as { machine: string }).machine);
  for (const secret of [M1, M2, ...fingerprints]) assert.ok(!(said[0] as string).includes(` ${secret}`) && !(said[0] as string).includes(secret.slice(0, 16)), secret);
});

test("an unknown machine on either side keeps the ID", (t) => {
  const unknownFirst = repertoireTemporaire(t);
  const id = stationId(unknownFirst, () => null);
  assert.equal(stationId(unknownFirst, () => "m1"), id);
  assert.equal(stationId(unknownFirst, () => "m2"), id);
  const knownFirst = repertoireTemporaire(t);
  const known = stationId(knownFirst, () => "m1");
  assert.equal(stationId(knownFirst, () => null), known);
  assert.equal(stationId(knownFirst, () => "m1"), known);
  assert.deepEqual(readdirSync(join(knownFirst, "kitchen")), ["station-id.json"], "nothing is set aside");
});

test("a problem with the ID is logged once when the kitchen starts, and every project is still served", { skip: posixOnly("the kitchen launches no agent on win32") }, async (t) => {
  const station = realpathSync.native(repertoireTemporaire(t));
  const gh = fauxGh(t);
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), "one acme/one main\nother acme/other main\n");
  for (const name of ["one", "other"]) {
    mkdirSync(join(station, name, "depot"), { recursive: true });
    const depot = join(station, name, "depot");
    git(depot, "init", "-q");
    mkdirSync(join(depot, ".brigade"));
    writeFileSync(join(depot, ".brigade", "kitchen.json"), "{}\n");
    git(depot, "add", "-A"); git(depot, "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "base");
    git(depot, "update-ref", "refs/remotes/origin/main", "HEAD");
  }
  writeFileSync(fileOf(station), "not json");
  const kitchen = spawn(process.execPath, [MAIN], { env: { ...ENV_GIT, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_GH_BIN: gh.bin }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
  kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
  // Each project's turn reaches GitHub (whose fake answers nothing), twice.
  const served = (name: string) => (said.match(new RegExp(`\\b${name}: turn failed — gh `, "g")) ?? []).length >= 2;
  await jusqua(() => served("one") && served("other"));
  // Each project's lock says it too (#5149): the kitchen's own line is once.
  const problems = said.split("\n").filter((line) => line.startsWith("kitchen: ") && line.includes("station's ID"));
  assert.equal(problems.length, 1, said);
  assert.match(problems[0] as string, /^kitchen: the station's ID is unusable — .*station-id\.json is not valid JSON; every project is still served$/);
  assert.equal(readFileSync(fileOf(station), "utf8"), "not json", "the broken file is kept");
});

test("the lock's code is a risk zone of the repository: the chef approves its merges", () => {
  const declared = JSON.parse(readFileSync(join(import.meta.dirname, "../../../.brigade/kitchen.json"), "utf8")) as { reviews: { paths: string[]; judge: string; proof: string | null }[] };
  const risk = declared.reviews.filter((r) => r.proof === null && r.judge === "chef").flatMap((r) => r.paths);
  assert.ok(risk.includes("runtime/src/lock/"), risk.join(", "));
});
