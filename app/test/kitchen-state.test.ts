// Ce qu'une station dit du projet qu'on lui a confié (vue/kitchen-state.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { kitchenState } from "../src/vue/kitchen-state.js";

describe("kitchen state", () => {
  it("says each state with its tone, and 'not read yet' for any other", () => {
    assert.deepEqual(kitchenState("servi"), { dit: "served", ton: "vert" });
    assert.deepEqual(kitchenState("a-autoriser"), { dit: "waiting for your authorization on GitHub", ton: "jaune" });
    assert.deepEqual(kitchenState("en-preparation"), { dit: "being prepared", ton: "gris" });
    assert.deepEqual(kitchenState("refuse"), { dit: "refused", ton: "rouge" });
    assert.deepEqual(kitchenState(undefined as never), { dit: "not read yet", ton: "gris" });
  });
});
