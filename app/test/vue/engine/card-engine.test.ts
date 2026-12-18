// La carte de la station dit le moteur qui cuit, dans ses trois états : le moteur choisi, le secours jusqu'à une heure, et
// le quota épuisé sans secours (la cuisine attend).
import assert from "node:assert/strict";
import { test } from "node:test";
import { linesOfEngine } from "../../../src/vue/engine/CardEngine.js";
import { nameOf } from "../../../src/vue/engine/engines.js";
import { documentOfFakes } from "../../helpers/document-of-fakes.ts";

process.env.TZ = "UTC";
const text = (shown: Parameters<typeof linesOfEngine>[1]) => linesOfEngine(documentOfFakes as never, shown).map((line: any) => [line.className, line.textContent]);
const at = (hour: number, minute: number) => { const d = new Date(); d.setHours(hour, minute, 0, 0); return d.getTime(); };

test("the main engine cooks: the card says its name and nothing else", () => {
  assert.deepEqual(text({ name: "Claude (subscription)", fallback: false, until: null }), [["moteur-de-la-carte", "engine: Claude (subscription)"]]);
});

test("the fallback cooks: the card says fallback and the time the main engine comes back", () => {
  assert.deepEqual(text({ name: "Codex", fallback: true, until: at(14, 5) }), [["moteur-de-la-carte moteur-en-secours", "engine: Codex (fallback, the main engine is back at 14:05)"]]);
});

test("no fallback while the quota is used up: the card says it waits, and until when", () => {
  assert.deepEqual(text({ name: "Claude (subscription)", fallback: false, until: at(9, 30) }), [["moteur-de-la-carte moteur-en-attente", "engine: Claude (subscription) (quota used up, waiting until 09:30)"]]);
});

test("an engine the list does not know is named by its key; no engine, no line", () => {
  assert.equal(nameOf([{ id: "a", name: "A" }], "b"), "b");
  assert.deepEqual(text(undefined), []);
});

test("an engine whose safeguards this computer cannot supply: the card says nothing cooks, and why, instead of naming the engine as if it cooked", () => {
  const lacks = 'engine Codex cannot supply the safeguard "isolation": the agent is isolated to its project';
  assert.deepEqual(text({ name: "Codex", fallback: true, until: null, lacks }), [["moteur-de-la-carte moteur-en-refus", `engine: Codex (nothing cooks here: ${lacks})`]]);
});

test("a fallback this computer cannot supply the safeguards of does not stop the main engine: the card says the fallback is unusable, not that nothing cooks", () => {
  const fallbackLacks = 'engine Codex cannot supply the safeguard "isolation": the agent is isolated to its project';
  const [name, line] = text({ name: "Claude (subscription)", fallback: false, until: null, fallbackLacks })[0] ?? [];
  assert.equal(line, `engine: Claude (subscription) (fallback unusable here: ${fallbackLacks})`);
  assert.doesNotMatch(String(line), /nothing cooks/);
  assert.match(String(name), /moteur-en-secours-inutilisable/);
});
