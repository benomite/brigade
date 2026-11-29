// L'app ouverte depuis l'image disque (#4269) : chmod échoue en EROFS, l'app ne plante pas.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { helpUsable } from "../src/pty.ts";

const error = (code: string) => Object.assign(new Error(code), { code });
const fs = (chmod: () => void, executable: boolean) => ({ existe: () => true, chmod, executable: () => executable });

describe("l'aide du pty en lecture seule", () => {
  const readOnly = () => { throw error("EROFS"); };
  const CASES: [string, ReturnType<typeof fs>, boolean | RegExp][] = [
    ["EROFS et aide déjà exécutable : l'app tourne", fs(readOnly, true), true],
    ["EROFS et aide non exécutable : inutilisable, sans lever", fs(readOnly, false), false],
    ["une autre erreur reste levée", fs(() => { throw error("EACCES"); }, true), /EACCES/],
    ["chmod réussi : utilisable", fs(() => {}, false), true],
    ["pas d'aide (Windows, Linux) : utilisable", { existe: () => false, chmod: readOnly, executable: () => false }, true],
  ];
  for (const [name, system, expected] of CASES) {
    test(name, () => {
      if (expected instanceof RegExp) assert.throws(() => helpUsable("x", system), expected);
      else assert.equal(helpUsable("x", system), expected);
    });
  }
});
