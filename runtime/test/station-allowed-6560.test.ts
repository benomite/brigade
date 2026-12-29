import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { REFUSAL_CODES, readSettings, stationLabels } from "../src/shared/index.ts";
import { shownKitchenSettings } from "../src/shared/kitchen-settings-of-project.ts";
import { stationId, stationRefusal } from "../src/lock/index.ts";

const root = mkdtempSync(join(tmpdir(), "station-"));
const settings = join(root, "settings.json");
writeFileSync(settings, '{"traits":["eu","company"]}');
process.env.BRIGADE_STATION_SETTINGS = settings;
const name = stationId(root);
const refusalOf = (stations: unknown) => stationRefusal((readSettings(JSON.stringify({ stations })) as { stations?: unknown }).stations, root);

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
  assert.deepEqual(stationLabels(settings), ["eu", "company"]);
  assert.deepEqual(stationLabels(join(root, "bad.json")), []);
  assert.deepEqual(stationLabels(join(root, "absent.json")), []);
});

test("the project's settings show a stations row: the rule, or the default", () => {
  const rowOf = (text: string | null) => shownKitchenSettings({ settings: readSettings(text), tools: { tools: [], legacyHosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: null }).rows.find((one) => one.key === "stations");
  assert.equal(rowOf(null)?.value, "default: any station");
  assert.equal(rowOf('{"stations":{"names":["a"],"traits":["eu"]}}')?.value, '{"names":["a"],"traits":["eu"]}');
});

test("a kitchen.json that cannot be read refuses the project, while a readable one without stations allows it", () => {
  assert.match(stationRefusal(undefined, root, ".brigade/kitchen.json cannot be read from origin/main: bad") ?? "", /cannot be read.*refuses the project/);
  assert.equal(stationRefusal(undefined, root, null), null);
});
