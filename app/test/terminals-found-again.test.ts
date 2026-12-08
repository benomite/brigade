// Les terminaux qu'une fenêtre rechargée retrouve (vue/terminals-found-again.js).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findAgainTheTerminals } from "../src/vue/terminals-found-again.js";

const terminal = (id: number) => ({ id }) as never;

describe("the terminals found again", () => {
  it("receives each open terminal, and writes only what it had written", async () => {
    const seen: string[] = [];
    await findAgainTheTerminals({ terminauxOuverts: async () => [{ terminal: terminal(1), ecrit: "hello" }, { terminal: terminal(2), ecrit: "" }] }, { receive: (one) => seen.push(`receive ${(one as { id: number }).id}`), write: (id, text) => seen.push(`write ${id} ${text}`) });
    assert.deepEqual(seen, ["receive 1", "write 1 hello", "receive 2"]);
  });

  it("opens the view all the same when the read fails, or when the bridge cannot read", async () => {
    const seen: string[] = [];
    const view = { receive: () => seen.push("receive"), write: () => seen.push("write") };
    await findAgainTheTerminals({ terminauxOuverts: async () => Promise.reject(new Error("no")) }, view);
    await findAgainTheTerminals({}, view);
    assert.deepEqual(seen, []);
  });
});
