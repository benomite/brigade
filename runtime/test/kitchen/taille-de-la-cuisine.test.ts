// gates: compte runtime/src/kitchen/
// runtime/src/kitchen/ stays under 1,000 lines (#4952): the same count as the one in kitchen.test.ts, alone in its file so that
// CI plays it on every pull request that touches the kitchen's files, against the result of merging it into its base.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

test("the kitchen stays under 1,000 lines, counted on the merge of a pull request into its base (#4952)", () => {
  const dir = join(import.meta.dirname, "../../src/kitchen");
  const lines = readdirSync(dir).reduce((sum, file) => sum + readFileSync(join(dir, file), "utf8").split("\n").length - 1, 0);
  assert.ok(lines < 1000, `${lines} lines`);
});
