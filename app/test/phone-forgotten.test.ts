// La connexion refusée d'un téléphone (vue/phone-forgotten.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forgetThePhone } from "../src/vue/phone-forgotten.js";

describe("forgetting the phone", () => {
  it("erases the connection first, then reloads the app", async () => {
    const order: string[] = [];
    await forgetThePhone({ oublierLeTelephone: async () => void order.push("forgotten") }, { reload: () => order.push("reload") });
    assert.deepEqual(order, ["forgotten", "reload"]);
  });

  it("reloads all the same on a bridge that cannot forget", async () => {
    let reloaded = false;
    await forgetThePhone({}, { reload: () => (reloaded = true) });
    assert.equal(reloaded, true);
  });
});
