import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { REFUSAL_CODES, readSettings } from "../src/shared/index.ts";
import { shownKitchenSettings } from "../src/shared/kitchen-settings-of-project.ts";
import { stationId } from "../src/lock/index.ts";
import { stationRule } from "../src/stations/index.ts";
import { readInService } from "../src/update/in-service.ts";
import { ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, fauxGh, jusqua, repertoireTemporaire } from "./outils.ts";

const root = mkdtempSync(join(tmpdir(), "station-"));
const settings = join(root, "settings.json");
writeFileSync(settings, '{"traits":["eu","company"]}');
process.env.BRIGADE_STATION_SETTINGS = settings;
const name = stationId(root);
const watching = (settings: ReturnType<typeof readSettings>, unreadable: string | null = null) => ({ settings: () => ("unreadable" in settings ? null : settings), unreadable: () => unreadable });
const refusalOf = (stations: unknown) => stationRule(watching(readSettings(JSON.stringify({ stations }))), root).veto()?.text ?? null;

test("a project with no stations key is cooked by any station", () => {
  assert.equal(refusalOf(undefined), null);
});

test("a station whose name is listed may cook the project, whatever its traits", () => {
  assert.equal(refusalOf({ names: [name], traits: ["us"] }), null);
});

test("a station that carries every listed trait may cook the project", () => {
  assert.equal(refusalOf({ traits: ["eu", "company"] }), null);
});

test("a station not listed by name is refused, and the reason names the rule, the station and its traits", () => {
  const reason = refusalOf({ names: ["berlin-2"] }) ?? "";
  assert.match(reason, /"stations"/);
  assert.ok(reason.includes(name));
  assert.match(reason, /company/);
});

test("a station missing one listed trait is refused", () => {
  assert.match(refusalOf({ traits: ["eu", "nuclear"] }) ?? "", /nuclear/);
});

test("a malformed stations value refuses even a station that is listed, and says what is expected", () => {
  for (const value of ["paris-1", [], { names: "x" }, { names: [name], traits: [1] }, { names: [] }, {}, null]) {
    const reason = refusalOf(value) ?? "";
    assert.match(reason, /expected \{"names"/, JSON.stringify(value));
    assert.ok(reason.includes(name));
  }
});

test("the refusal has its own code", () => {
  assert.ok((REFUSAL_CODES as readonly string[]).includes("station-not-allowed"));
});

test("a station's traits come from its settings file, none when malformed or absent", () => {
  writeFileSync(join(root, "bad.json"), '{"traits":"eu"}');
  const traitsOf = (file: string) => { process.env.BRIGADE_STATION_SETTINGS = file; return refusalOf({ names: ["nobody"] }); };
  assert.ok(traitsOf(settings)?.includes('["eu","company"]'));
  assert.ok(traitsOf(join(root, "bad.json"))?.includes("with traits []"));
  assert.ok(traitsOf(join(root, "absent.json"))?.includes("with traits []"));
  process.env.BRIGADE_STATION_SETTINGS = settings;
});

test("the project's settings show a stations row: the rule, or the default", () => {
  const rowOf = (text: string | null) => shownKitchenSettings({ settings: readSettings(text), tools: { tools: [], legacyHosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: null }).rows.find((one) => one.key === "stations");
  assert.equal(rowOf(null)?.value, "default: any station");
  assert.equal(rowOf('{"stations":{"names":["a"],"traits":["eu"]}}')?.value, '{"names":["a"],"traits":["eu"]}');
});

test("a kitchen.json that cannot be read refuses the project, while a readable one without stations allows it", () => {
  assert.match(stationRule(watching(readSettings(null), ".brigade/kitchen.json cannot be read from origin/main: bad"), root).veto()?.text ?? "", /cannot be read.*refuses the project/);
  assert.equal(stationRule(watching(readSettings(null)), root).veto(), null);
  assert.equal(stationRule(watching(readSettings(null), "unreadable"), root).veto()?.code, "station-not-allowed");
});

test("an agent never launches while the station refuses the project, and launches again once it may cook it", () => {
  const launch = (unreadable: string | null) => stationRule(watching(readSettings(null), unreadable), root).guard((role: string) => `launched ${role}`)("cook");
  assert.throws(() => launch("kitchen.json cannot be read"), /no agent launched: kitchen.json cannot be read.*refuses the project/);
  assert.equal(launch(null), "launched cook");
});

test("a turn on a project whose kitchen.json cannot be read takes no ticket: the station refuses it and GitHub is never called", { skip: process.platform === "win32" && "the kitchen launches no agent on win32" }, async (t) => {
  const station = realpathSync.native(repertoireTemporaire(t));
  const gh = fauxGh(t);
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), "unread acme/unread main\n");
  mkdirSync(join(station, "unread", "depot"), { recursive: true });
  execFileSync("git", ["-C", join(station, "unread", "depot"), "init", "-q"], { env: ENV_GIT });
  const kitchen = spawn(process.execPath, [join(import.meta.dirname, "../src/kitchen/main.ts")], { env: { ...ENV_GIT, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_KITCHEN_TURN_SECONDS: "0.05", BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_GH_BIN: gh.bin }, stdio: "ignore" });
  t.after(() => void kitchen.kill("SIGKILL"));
  await jusqua(() => readInService(station)?.causes?.unread === "station-not-allowed");
  assert.match(readInService(station)?.refuses.unread ?? "", /cannot be read.*refuses the project/);
  assert.deepEqual(gh.appels().filter((args) => !args.some((arg) => arg.startsWith("/gists"))), []);
});
