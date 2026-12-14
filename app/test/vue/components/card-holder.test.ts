// A card held by an agent shows that role's mark in place of the state word: the word is the mark's accessible label and hover title.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { card, holderOption } from "../../../src/vue/components/card/card.js";
import { AGENT_ROLES, WORDS } from "../../../src/vue/components/role-mark/role-mark.js";
import { Fake } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const gestures = { openCard() {}, openIssue() {}, showCard() {} };
const one = { ticket: 7, title: "A ticket", url: "", tries: 0, pr: null };
const marksOf = (made: Fake): Fake[] => {
  const found: Fake[] = [];
  const walk = (node: Fake | string) => { if (typeof node === "string") return; if (node.className === "role-mark") found.push(node); node.children.forEach(walk); };
  walk(made);
  return found;
};
const textOf = (node: Fake | string): string => (typeof node === "string" ? node : `${node.textContent ?? ""}${node.children.map(textOf).join("")}`);

describe("the mark of the agent holding a card", () => {
  for (const role of AGENT_ROLES) {
    test(`${role}: the mark shows, with its word as label and hover, and no state word as text`, () => {
      const made = card(doc, one, { holder: role, gestures }) as Fake;
      const [mark, ...others] = marksOf(made);
      assert.equal(others.length, 0);
      assert.equal(mark?.dataset.role, role);
      assert.equal(mark?.ariaLabel, WORDS[role]);
      assert.equal(mark?.title, WORDS[role]);
      assert.equal(made.dataset.holder, role);
      assert.ok(!textOf(made).includes(WORDS[role]), "the word is not written as text");
    });
  }
  test("a cooking card is held by the cook, a Backlog card by the manager, a card in pass by the pass; the other columns by no one and their cards are unchanged", () => {
    assert.deepEqual(holderOption("cooking"), { holder: "cook" });
    assert.deepEqual(holderOption("pass"), { holder: "pass" });
    assert.deepEqual(holderOption("backlog"), { holder: "manager" });
    for (const column of ["ready", "parked", "served"]) assert.deepEqual(holderOption(column), {});
    const plain = card(doc, one, { gestures }) as Fake;
    assert.equal(marksOf(plain).length, 0);
    assert.equal(plain.dataset.holder, undefined);
  });
});
