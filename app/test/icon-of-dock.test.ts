// L'icône du Dock : absente du bundle, elle ne fait pas échouer le démarrage.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { setTheIconOfDock } from "../src/icon-of-dock.ts";

describe("l'icône du Dock", () => {
  for (const [name, exists, expected] of [["posée quand le fichier existe", true, ["/i.png"]], ["fichier absent : rien n'est posé, rien ne lève", false, []]] as const) {
    test(name, () => {
      const setEntries: string[] = [];
      assert.equal(setTheIconOfDock("/i.png", (c) => setEntries.push(c), () => exists), exists);
      assert.deepEqual(setEntries, expected);
    });
  }

  test("un rejet de la pose est avalé", () => {
    assert.equal(setTheIconOfDock("/i.png", () => { throw new Error("no such file"); }, () => true), false);
  });
});
