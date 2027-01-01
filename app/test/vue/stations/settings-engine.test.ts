import assert from "node:assert/strict";
import { test } from "node:test";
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
    assert.deepEqual(ENGINES_SHOWN, read.engines);
  const lines = draw({ choix: "claude-subscription", secours: null, offerts: TWO });
  assert.deepEqual(options(selectOf(lines, "engine")), [["claude-subscription", "Claude (subscription)"], ["codex", "Codex"]]);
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

const WITH_ENDPOINT = [...TWO, { id: "endpoint", name: "Model endpoint" }];
const inputOf = (lines: any[], label: string) => lines.flatMap(all).find((node) => node.tagName === "INPUT" && node.ariaLabel === label);
const buttonOf = (lines: any[], text: string) => lines.flatMap(all).find((node) => node.tagName === "BUTTON" && node.textContent === text);
const drawWith = (state: object, gestures: object = {}) => linesOfTheStationLocale(documentOfFakes as never, { poste: "this Mac", projet: "p", ...state } as never, gestures as never);

test("picking the model endpoint before it is set writes nothing and asks for its address, its model and its key, under the engine it was picked for (#6734)", () => {
  const changes: unknown[] = [], chosen: unknown[] = [];
  const before = drawWith({ moteurs: { choix: "claude-subscription", secours: null, offerts: WITH_ENDPOINT, endpoint: null } }, { moteur: (change: unknown) => changes.push(change), endpointChosen: (slot: unknown) => chosen.push(slot) });
  assert.equal(inputOf(before, "address"), undefined);
  const engine = selectOf(before, "engine");
  engine.value = "endpoint";
  engine.declencher("change");
  assert.deepEqual([changes, chosen], [[], ["engine"]]);
  const asked = drawWith({ moteurs: { choix: "claude-subscription", secours: null, offerts: WITH_ENDPOINT, endpoint: null }, endpointFor: "engine" }, { moteur: (change: unknown) => changes.push(change) });
  assert.equal(selectOf(asked, "engine").value, "endpoint");
  assert.equal(inputOf(asked, "key").type, "password");
  inputOf(asked, "address").value = " https://models.example.com/v1 ";
  inputOf(asked, "model").value = "open-model";
  inputOf(asked, "key").value = "sk-typed";
  buttonOf(asked, "Try and save").click();
  assert.deepEqual(changes, [{ engine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", key: "sk-typed" } }]);
});

test("a saved model endpoint shows its model and host and that a key is saved, never the key; saved again with an empty key, it sends none (#6734)", () => {
  const changes: unknown[] = [];
  const lines = drawWith({ moteurs: { choix: "endpoint", secours: null, offerts: WITH_ENDPOINT, endpoint: { baseUrl: "https://models.example.com/v1", host: "models.example.com", model: "open-model", key: true } }, moteurDit: { fait: "open-model answers at models.example.com · saved on this computer" } }, { moteur: (change: unknown) => changes.push(change) });
  const row = lines.find((line: any) => line.children[0]?.textContent.startsWith("model endpoint"));
  assert.equal(row?.children[1]?.textContent, "open-model · models.example.comkey saved");
  assert.deepEqual([inputOf(lines, "address").value, inputOf(lines, "model").value, inputOf(lines, "key").value, inputOf(lines, "key").placeholder], ["https://models.example.com/v1", "open-model", "", "saved, not shown: empty keeps it"]);
  assert.ok(lines.flatMap(all).some((node: any) => node.textContent === "open-model answers at models.example.com · saved on this computer"));
  buttonOf(lines, "Try and save").click();
  assert.deepEqual(changes, [{ endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model" } }]);
});

test("a fallback on the model endpoint shows its row too; another engine and fallback show none (#6734)", () => {
  const endpoint = { baseUrl: "http://localhost:11434/v1", host: "localhost:11434", model: "local", key: false };
  assert.ok(inputOf(drawWith({ moteurs: { choix: "claude-subscription", secours: "endpoint", offerts: WITH_ENDPOINT, endpoint } }), "model"));
  assert.equal(inputOf(drawWith({ moteurs: { choix: "claude-subscription", secours: "codex", offerts: WITH_ENDPOINT, endpoint } }), "model"), undefined);
});
