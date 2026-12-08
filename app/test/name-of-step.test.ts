// Le nom d'une étape (vue/name-of-step.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nameOfStep } from "../src/vue/name-of-step.js";

describe("name of step", () => {
  it("names the step, never its flags or arguments", () => {
    assert.equal(nameOfStep("facts"), "the station's “facts” step");
    assert.equal(nameOfStep("status --json <ticket>"), "the station's “status” step");
  });
});
