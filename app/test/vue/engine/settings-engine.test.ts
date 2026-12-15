// The station's settings offer the engines that run (the runtime's `ENGINES`) as the engine and as the fallback, and a change
// is handed to the station's settings.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ENGINES as RUNTIME } from "../../../../runtime/src/engine/index.ts";
import { ENGINES_SHOWN, shownSettings, readSettingsOfTheStation } from "../../../src/settings-of-the-station.ts";
import { linesOfTheStationLocale } from "../../../src/vue/project/stations/LocalStation.js";
import { documentOfFakes } from "../../helpers/document-of-fakes.ts";

const all = (node: any): any[] => [node, ...node.children.flatMap(all)];
const selectOf = (lines: any[], label: string) => lines.flatMap(all).find((node) => node.tagName === "SELECT" && node.ariaLabel === label);
const options = (select: any) => select.children.map((option: any) => [option.value, option.textContent]);

const TWO = [{ id: "claude-subscription", name: "Claude (subscription)" }, { id: "codex", name: "Codex" }];
const draw = (moteurs: { choix: string; secours: string | null; offerts: typeof TWO }, change = (_: unknown) => {}) =>
  linesOfTheStationLocale(documentOfFakes as never, { poste: "this Mac", projet: "p", moteurs } as never, { moteur: change as never });

test("the settings offer the runtime's engines and no other, as the engine and as the fallback", () => {
  const read = shownSettings(readSettingsOfTheStation("/nowhere/s.json", { clone: "/c", worktrees: "/w" }), "/nowhere");
  assert.ok(!("refus" in read) && "engines" in read);
  assert.deepEqual(read.engines, RUNTIME.map((one) => ({ id: one.id, name: one.name })));
  assert.deepEqual(ENGINES_SHOWN, read.engines);
  const lines = draw({ choix: "claude-subscription", secours: null, offerts: TWO });
  assert.deepEqual(options(selectOf(lines, "engine")), [["claude-subscription", "Claude (subscription)"], ["codex", "Codex"]]);
  // The fallback is one of them other than the engine, or none.
  assert.deepEqual(options(selectOf(lines, "fallback engine")), [["", "none"], ["codex", "Codex"]]);
});

test("changing the engine or the fallback hands the change to the station's settings; none removes the fallback", () => {
  const changes: unknown[] = [];
  const lines = draw({ choix: "claude-subscription", secours: "codex", offerts: TWO }, (change) => changes.push(change));
  const engine = selectOf(lines, "engine");
  engine.value = "codex";
  engine.declencher("change");
  const fallback = selectOf(lines, "fallback engine");
  assert.equal(fallback.value, "codex");
  fallback.value = "";
  fallback.declencher("change");
  assert.deepEqual(changes, [{ engine: "codex" }, { fallbackEngine: null }]);
});
