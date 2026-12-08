// La carte du tableau de cuisine, telle que la fiche la prend (vue/card-of-board.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardOfBoard } from "../src/vue/card-of-board.js";

describe("card of board", () => {
  it("keeps the board card whole, names its column, and says a PR only when there is one", () => {
    const one = { ticket: 12, title: "Fix it", pr: null } as unknown as Parameters<typeof cardOfBoard>[0];
    const card = cardOfBoard(one, "in progress");
    assert.equal(card.ticket, 12);
    assert.deepEqual(card.fiche, { titre: { valeur: "Fix it" }, priorite: { sans: "not read" }, issue: true });
    assert.equal(card.tableau?.carte, one);
    assert.equal(card.tableau?.colonne, "In progress");
    const withPr = cardOfBoard({ ...one, pr: 5 } as unknown as typeof one, "done");
    assert.equal(withPr.fiche?.pr, true);
  });
});
