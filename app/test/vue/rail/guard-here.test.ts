// Cet ordinateur choisi pour un projet réglé pour cuire sur un serveur : le dire d'abord, partir à la confirmation.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdGuardHere } from "../../../src/vue/rail/guard-here.js";

test("sans serveur, le geste part tout de suite et rien n'est dit", () => {
  let rested = 0;
  let went = 0;
  const here = holdGuardHere(() => void (rested += 1));
  here.guardHere({ nom: "p" }, undefined, () => void (went += 1));
  assert.deepEqual({ went, rested, warned: here.warned() }, { went: 1, rested: 0, warned: undefined });
});

test("avec un serveur, l'avertissement attend : le geste ne part qu'à la confirmation, une seule fois", () => {
  let rested = 0;
  let went = 0;
  const here = holdGuardHere(() => void (rested += 1));
  here.guardHere({ nom: "p" }, { nom: "box" }, () => void (went += 1));
  assert.equal(went, 0);
  assert.equal(rested, 1);
  assert.equal(here.warned()?.projet, "p");
  assert.equal(here.warned()?.serveur, "box");
  here.confirm();
  here.confirm();
  assert.equal(went, 1);
  assert.equal(here.warned(), undefined);
});

test("y renoncer efface l'avertissement, repose l'onglet et ne lance rien", () => {
  let rested = 0;
  let went = 0;
  const here = holdGuardHere(() => void (rested += 1));
  here.guardHere({ nom: "p" }, { nom: "box" }, () => void (went += 1));
  here.giveUp();
  assert.deepEqual({ went, rested, warned: here.warned() }, { went: 0, rested: 2, warned: undefined });
});
