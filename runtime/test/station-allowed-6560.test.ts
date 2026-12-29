import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readSettings, readStationsRule, REFUSAL_CODES, stationRefusal, stationTraits } from "../src/shared/index.ts";
import { shownKitchenSettings } from "../src/shared/kitchen-settings-of-project.ts";

const declared = (stations: unknown) => (readSettings(JSON.stringify({ stations })) as { stations?: ReturnType<typeof readStationsRule> }).stations;
const eu = { name: "paris-1", traits: ["eu", "company"] };

test("a project with no stations key is cooked by any station", () => {
  assert.equal(stationRefusal(declared(undefined), eu), null);
});

test("a station whose name is listed may cook the project, whatever its traits", () => {
  assert.equal(stationRefusal(declared({ names: ["paris-1"], traits: ["us"] }), eu), null);
});

test("a station that carries every listed trait may cook the project", () => {
  assert.equal(stationRefusal(declared({ traits: ["eu", "company"] }), eu), null);
});

test("a station not listed by name is refused, and the reason names the rule, the station and its traits", () => {
  const reason = stationRefusal(declared({ names: ["berlin-2"] }), eu) ?? "";
  assert.match(reason, /"stations"/);
  assert.match(reason, /paris-1/);
  assert.match(reason, /eu/);
  assert.match(reason, /berlin-2/);
});

test("a station missing one listed trait is refused", () => {
  assert.match(stationRefusal(declared({ traits: ["eu", "nuclear"] }), eu) ?? "", /"nuclear"/);
});

test("a malformed stations value refuses every station, even one that would be listed, and says what is wrong", () => {
  for (const value of ["paris-1", [], { names: "paris-1" }, { traits: [1] }, { names: [] }, {}]) {
    const reason = stationRefusal(declared(value), eu);
    assert.notEqual(reason, null, JSON.stringify(value));
    assert.match(reason as string, /"stations"/);
  }
  assert.match(stationRefusal(declared({ names: "paris-1" }), eu) ?? "", /"names" that is not a list/);
});

test("the refusal has its own code", () => {
  assert.ok((REFUSAL_CODES as readonly string[]).includes("station-not-allowed"));
});

test("a station's traits come from its settings file, none when absent or malformed", () => {
  const dir = mkdtempSync(join(tmpdir(), "traits-"));
  const file = join(dir, "settings.json");
  writeFileSync(file, '{"traits":["eu","company"]}');
  assert.deepEqual(stationTraits(file), ["eu", "company"]);
  writeFileSync(file, '{"traits":"eu"}');
  assert.deepEqual(stationTraits(file), []);
  assert.deepEqual(stationTraits(undefined), []);
});

test("the project's settings show a stations row: the rule, or the default, or what is wrong", () => {
  const rowOf = (text: string | null) => shownKitchenSettings({ settings: readSettings(text), tools: { tools: [], legacyHosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: null }).rows.find((one) => one.key === "stations");
  assert.equal(rowOf(null)?.value, "default: any station");
  assert.equal(rowOf('{"stations":{"names":["a"],"traits":["eu"]}}')?.value, "names: a · traits: eu");
  assert.match(rowOf('{"stations":3}')?.problems[0] ?? "", /not an object/);
});
