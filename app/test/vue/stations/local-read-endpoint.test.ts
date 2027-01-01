import assert from "node:assert/strict";
import { test } from "node:test";
import { localStationReader } from "../../../src/vue/project/stations/LocalRead.js";
import { documentOfFakes } from "../../helpers/document-of-fakes.ts";
import { repos } from "../../helpers/false-vue.ts";

const all = (node: any): any[] => [node, ...node.children.flatMap(all)];
const find = (lines: any[], tag: string, label: string) => lines.flatMap(all).find((node) => node.tagName === tag && (node.ariaLabel === label || node.textContent === label));
const ENGINES = [{ id: "claude-subscription", name: "Claude (subscription)" }, { id: "endpoint", name: "Model endpoint" }];
const SAVED = { baseUrl: "https://models.example.com/v1", host: "models.example.com", model: "open-model", key: true };

function played(answers: Array<{ fait: string } | { refus: string }>) {
  const written: unknown[] = [];
  let settings: object = { engine: "claude-subscription", fallbackEngine: null, engines: ENGINES, endpoint: null };
  const reader = localStationReader({
    doc: documentOfFakes as never,
    pont: {
      dossiersDeLaStation: async () => ({ clone: "/c", worktrees: "/w" }),
      lireReglagesDeLaStation: async () => settings,
      ecrireReglagesDeLaStation: async (change: unknown) => {
        written.push(change);
        const answer = answers.shift() ?? { refus: "no answer" };
        if ("fait" in answer) settings = { ...settings, engine: "endpoint", endpoint: SAVED };
        return answer;
      },
    },
    poste: () => ({ nom: "this Mac" }),
    telephone: () => false,
    stations: () => [],
    locale: () => null,
    redessiner: () => {},
  });
  const lines = () => reader.details({ nom: "p" }, { id: "here", ici: true });
  return { written, lines };
}

test("on this computer's card, the model endpoint is picked, given, tried and saved; a refused try keeps what was typed and says why, a saved one shows no key (#6734)", async () => {
  const { written, lines } = played([{ refus: "nothing was saved: models.example.com refuses the key (HTTP 401)" }, { fait: "open-model answers at models.example.com · saved on this computer" }]);
  lines();
  await repos();
  const engine = find(lines(), "SELECT", "engine");
  engine.value = "endpoint";
  engine.declencher("change");
  const asked = lines();
  for (const [label, value] of [["address", "https://models.example.com/v1"], ["model", "open-model"], ["key", "sk-wrong"]] as const) {
    const field = find(asked, "INPUT", label);
    field.value = value;
    field.declencher("input");
  }
  find(asked, "BUTTON", "Try and save").click();
  assert.ok(find(lines(), "P", "Trying https://models.example.com/v1…"));
  await repos();
  const refused = lines();
  assert.ok(refused.flatMap(all).some((node: any) => node.textContent.includes("refuses the key (HTTP 401)")));
  assert.deepEqual(["address", "model", "key"].map((label) => find(refused, "INPUT", label)?.value), ["https://models.example.com/v1", "open-model", "sk-wrong"]);
  assert.equal(find(refused, "SELECT", "engine").value, "endpoint");
  const key = find(refused, "INPUT", "key");
  key.value = "sk-right";
  key.declencher("input");
  find(refused, "BUTTON", "Try and save").click();
  await repos();
  const saved = lines();
  assert.deepEqual(written, [
    { engine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", key: "sk-wrong" } },
    { engine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", key: "sk-right" } },
  ]);
  assert.ok(find(saved, "P", "open-model answers at models.example.com · saved on this computer"));
  assert.deepEqual(["address", "model", "key"].map((label) => find(saved, "INPUT", label)?.value), ["https://models.example.com/v1", "open-model", ""]);
  assert.ok(!saved.flatMap(all).some((node: any) => `${node.textContent}${node.value ?? ""}`.includes("sk-right")));
});
