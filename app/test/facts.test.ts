// Ce que l'app dessine des faits que la box rend : la commande lue, et la durée dite comme `status` la dit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { COMMAND, duration } from "../src/facts.ts";

test("la commande lue est `facts`", () => {
  assert.equal(COMMAND, "facts");
});

test("une durée se dit comme `status` la dit", () => {
  assert.deepEqual([0, 999, 59_000, 60_000, 12 * 60_000, 3_599_000, 3_600_000, (3 * 60 + 2) * 60_000, 24 * 3_600_000 - 1, 2 * 24 * 3_600_000].map(duration), ["0 s", "0 s", "59 s", "1 min", "12 min", "59 min", "1 h 00", "3 h 02", "23 h 59", "2 d"]);
  // Deux horloges ne se croisent pas ici — mais une forme écrite à la main ne doit pas rendre un âge négatif.
  assert.equal(duration(-5_000), "0 s");
});
