import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buttonAction, priceSays } from "../src/vue/components/action-button/action-button.js";
import { Fake } from "./helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };

describe("le bouton d'action", () => {
  const rendered = (options?: Parameters<typeof buttonAction>[3]) => buttonAction(doc, "resume", () => {}, options) as Fake;

  test("recommandé, il se distingue des autres", () => {
    assert.equal(rendered({ recommande: true }).children[0]?.className, "recommande");
    assert.equal(rendered().children[0]?.className, "");
  });

  test("un prix nul ou absent ne rend ni survol ni icône", () => {
    for (const price of [undefined, null, 0, "", "  "]) assert.equal(rendered({ prix: price }).childElementCount, 1, String(price));
  });

  test("un prix est dans le survol, et nulle part en clair", () => {
    const action = rendered({ prix: "about 2 000 tokens" });
    assert.equal(action.childElementCount, 2);
    assert.equal(action.textContent.includes("tokens"), false);
    action.children[1]!.children[0]!.declencher("mouseenter");
    assert.ok(action.textContent.includes("about 2 000 tokens"));
  });
});

describe("le prix d'un geste", () => {
  test("nul, absent ou vide, il ne dit rien ; sinon il se dit tel quel", () => {
    for (const price of [undefined, null, 0, -1, "", "  "]) assert.equal(priceSays(price), "", String(price));
    assert.equal(priceSays(3), "3");
    assert.equal(priceSays(" about 3 "), "about 3");
  });
});
