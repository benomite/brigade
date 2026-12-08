// La phrase d'une étape de déménagement (vue/move-step.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sentenceOfMoveStep } from "../src/vue/move-step.js";

describe("move step", () => {
  it("says where each step of a move stands", () => {
    assert.equal(sentenceOfMoveStep("demandee"), "asked: it cooks here until the other is ready");
    assert.equal(sentenceOfMoveStep("acceptee"), "accepted: its kitchen is closing here");
    assert.equal(sentenceOfMoveStep("remise"), "handed over: it opens there in a moment");
  });
});
