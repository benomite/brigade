// La raison d'une lecture ratée, en une ligne (vue/reason-of-failure.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reasonOfTheFailure } from "../src/vue/reason-of-failure.js";

describe("reason of the failure", () => {
  it("is the first line of what a failed read said, and nothing for a board", () => {
    const base = { projet: "p", demande: 1, a: "2026-12-08T10:00:00Z", titre: "T" };
    assert.equal(reasonOfTheFailure({ ...base, informe: "  this is not JSON\nsecond line", rendu: "" }), "this is not JSON");
    assert.equal(reasonOfTheFailure({ ...base, erreur: "no route\nmore" } as never), "no route");
    assert.equal(reasonOfTheFailure({ ...base, tableau: {} } as never), "");
  });
});
