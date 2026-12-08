// Les questions des cartes de TODO, par projet et ticket (vue/cards-scopes.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cardsScopes } from "../src/vue/cards-scopes.js";

describe("cards scopes", () => {
  it("keys each TODO question by project and ticket, across cards and others, and skips cards without a TODO", () => {
    const columns = [
      { cartes: [{ ticket: 1, todo: { question: "Which?" } }, { ticket: 2 }], autres: [{ ticket: 3, todo: { question: null } }] },
      { cartes: [] },
    ] as unknown as Parameters<typeof cardsScopes>[1];
    assert.deepEqual([...cardsScopes({ nom: "p" }, columns)], [["p#1", "Which?"], ["p#3", null]]);
  });
});
