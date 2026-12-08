import assert from "node:assert/strict";
import test from "node:test";
import { turnsUntil } from "./support/fake-kitchen.ts";

test("turnsUntil returns once the condition holds, and throws naming the condition when it never does", async () => {
  let turns = 0;
  await turnsUntil(() => turns === 3, async () => { turns++; }, 0);
  assert.equal(turns, 3);
  await assert.rejects(
    turnsUntil(() => turns === -1, async () => { turns++; }, 0),
    /turnsUntil: still false after 100 turns: \(\) => turns === -1\. Assert why the kitchen did not get there/,
  );
});
