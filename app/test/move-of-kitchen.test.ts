// Le déménagement d'une cuisine, en route et choisi (vue/move-of-kitchen.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inMovement, holdTheMove } from "../src/vue/move-of-kitchen.js";
import { Fake } from "./helpers/false-vue.ts";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";

describe("a move in progress", () => {
  it("says where the kitchen is going, with its step and its words at the hover", () => {
    const said = inMovement(documentOfFakes, { de: "a", vers: "box", etape: "acceptee", dit: "waiting for box" } as never) as unknown as Fake;
    assert.equal(said.textContent, " · moving to box…");
    assert.equal(said.className, "en-mouvement");
    assert.match(said.title, /^moving .+\nwaiting for box$/);
  });

  it("leaves out the words of a step that says nothing", () => {
    const said = inMovement(documentOfFakes, { de: "a", vers: "box", etape: "acceptee", dit: "" } as never) as unknown as Fake;
    assert.doesNotMatch(said.title, /\n/);
  });
});

describe("the move whose choice is open", () => {
  it("is open for one project, and closing it hides and empties the choice", () => {
    const choice = new Fake("section");
    choice.append(new Fake("p"));
    choice.hidden = false;
    const move = holdTheMove(choice as unknown as HTMLElement);
    assert.equal(move.now, undefined);
    const opened = move.open("alpha");
    assert.deepEqual(move.now, { projet: "alpha", part: false });
    opened.part = true;
    assert.equal((move as { now?: { part: boolean } }).now?.part, true, "the move that leaves is the one the holder shows");
    move.close();
    assert.equal(move.now, undefined);
    assert.equal(choice.hidden, true);
    assert.equal(choice.children.length, 0);
  });
});
