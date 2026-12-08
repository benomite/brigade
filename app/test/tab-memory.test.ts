// L'onglet retenu de chaque projet (vue/tab-memory.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tabMemory } from "../src/vue/tab-memory.js";

const storageOf = (initial?: string) => {
  const values = new Map<string, string>(initial === undefined ? [] : [["brigade.onglets-des-projets", initial]]);
  return { values, getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
};

describe("tab memory", () => {
  it("reads the tabs kept in storage, and drops those that no longer exist", () => {
    const memory = tabMemory(storageOf('{"a":"rail","b":"gone"}'), ["rail", "stations"]);
    assert.equal(memory.tabOf("a"), "rail");
    assert.equal(memory.tabOf("b"), undefined);
  });
  it("writes every retained tab back to storage", () => {
    const storage = storageOf();
    const memory = tabMemory(storage, ["rail", "stations"]);
    memory.retain("a", "stations");
    assert.equal(memory.tabOf("a"), "stations");
    assert.deepEqual(JSON.parse(storage.values.get("brigade.onglets-des-projets") ?? ""), { a: "stations" });
  });
  it("starts empty when storage is unreadable or missing", () => {
    assert.equal(tabMemory(storageOf("{not json"), ["rail"]).tabOf("a"), undefined);
    assert.equal(tabMemory(undefined, ["rail"]).tabOf("a"), undefined);
  });
});
