// The TODO card the keyboard holds (vue/card-held.js): held while the keyboard is on it, released when it leaves.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { heldCardOf } from "../src/vue/card-held.js";
import { Fake } from "./helpers/false-vue.ts";

const project = { nom: "p" } as never;

const make = (currentName: string | undefined = "p") => {
  const redrawn: string[] = [];
  const rail = new Fake("div");
  const held = heldCardOf({ rail: rail as never, current: () => (currentName === undefined ? undefined : ({ nom: currentName } as never)), setRail: (one: { nom: string }) => void redrawn.push(one.nom) });
  const card = new Fake("div");
  held.hold(project, 3, "q?", card as never, card as never);
  return { held, rail, card, redrawn };
};

describe("card held", () => {
  it("holds the card when the keyboard enters it, and says which", () => {
    const { held, card } = make();
    assert.equal(held.held(), undefined);
    card.declencher("focusin");
    assert.equal(held.held()?.ticket, 3);
    assert.equal(held.held()?.question, "q?");
    assert.equal(held.held()?.gele, false);
  });
  it("the keyboard leaving the rail releases the card, and redraws the rail only if a reading came meanwhile", () => {
    const { held, card, redrawn } = make();
    card.declencher("focusin");
    card.declencher("focusout", { relatedTarget: null });
    assert.equal(held.held(), undefined);
    assert.deepEqual(redrawn, []);
    card.declencher("focusin");
    (held.held() as { gele: boolean }).gele = true;
    card.declencher("focusout", { relatedTarget: null });
    assert.deepEqual(redrawn, ["p"]);
  });
  it("the keyboard moving inside the card keeps it held; release of another project's ticket changes nothing", () => {
    const { held, card } = make();
    card.declencher("focusin");
    const inside = new Fake("button");
    card.append(inside);
    card.declencher("focusout", { relatedTarget: inside });
    assert.ok(held.held());
    held.releaseOf("p", 4);
    held.releaseOf("q", 3);
    assert.ok(held.held());
    held.releaseOf("p", 3);
    assert.equal(held.held(), undefined);
  });
  it("a release that asks no redraw leaves the rail alone, even with a reading held", () => {
    const { held, card, redrawn } = make();
    card.declencher("focusin");
    (held.held() as { gele: boolean }).gele = true;
    held.release(card as never, false);
    assert.deepEqual(redrawn, []);
  });
});
