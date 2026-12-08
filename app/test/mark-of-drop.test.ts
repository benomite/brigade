// Le trait de la case glissée dans la barre (vue/mark-of-drop.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { markRepository } from "../src/vue/mark-of-drop.js";
import { Fake } from "./helpers/false-vue.ts";

describe("the line of the dragged entry", () => {
  const bar = () => {
    const entries = [new Fake("button"), new Fake("button"), new Fake("button")];
    return { entries, bar: { children: entries } as never };
  };

  it("sits on one entry only, before or after it", () => {
    const { entries, bar: of } = bar();
    markRepository(of, entries[1] as never, "avant");
    assert.deepEqual(entries.map((entry) => entry.className), ["", "depot-avant", ""]);
    markRepository(of, entries[2] as never, "apres");
    assert.deepEqual(entries.map((entry) => entry.className), ["", "", "depot-apres"]);
  });

  it("is erased when no entry is under the pointer", () => {
    const { entries, bar: of } = bar();
    markRepository(of, entries[0] as never, "avant");
    markRepository(of, undefined, "avant");
    assert.deepEqual(entries.map((entry) => entry.className), ["", "", ""]);
  });
});
