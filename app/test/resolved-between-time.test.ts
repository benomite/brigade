// Ce qu'une lecture dit d'une carte de TODO tenue (vue/resolved-between-time.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolvedBetweenTime } from "../src/vue/resolved-between-time.js";
import { LIST_OF_CHEF } from "../src/vue/todo/todo.js";

const card = (ticket: number, question?: string) => ({ ticket, ...(question === undefined ? {} : { todo: { question } }) });
const rail = (columns: { nom: string; cartes: unknown[] }[], hors: unknown[] = []) => ({ colonnes: columns, hors }) as never;

describe("resolved between time", () => {
  it("says nothing while the card is still in TODO with the same question", () => {
    const read = rail([{ nom: LIST_OF_CHEF, cartes: [card(7, "ok?")] }]);
    assert.equal(resolvedBetweenTime(read, 7, "ok?"), undefined);
    assert.equal(resolvedBetweenTime(read, 7, undefined), undefined);
  });
  it("says the question changed, and where the card went otherwise", () => {
    assert.match(resolvedBetweenTime(rail([{ nom: LIST_OF_CHEF, cartes: [card(7, "new?")] }]), 7, "old?") ?? "", /^its question changed meanwhile — your text is kept here/);
    assert.match(resolvedBetweenTime(rail([{ nom: "Doing", cartes: [card(7)] }]), 7, "q") ?? "", /^resolved meanwhile: #7 is now in Doing — /);
    assert.match(resolvedBetweenTime(rail([{ nom: LIST_OF_CHEF, cartes: [card(7)] }]), 7, "q") ?? "", /#7 no longer takes an answer on its card/);
    assert.match(resolvedBetweenTime(rail([], [card(7)]), 7, "q") ?? "", /#7 is now outside the columns/);
    assert.match(resolvedBetweenTime(rail([]), 7, "q") ?? "", /#7 has left the rail/);
  });
});
