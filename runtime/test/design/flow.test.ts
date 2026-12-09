// The design review's diagram (docs/design-review-flow.md) is drawn from a table that the real code is held to.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { FLOWS, page, reach } from "./flow-model.ts";

describe("the design review's flow", () => {
  for (const flow of FLOWS) {
    test(`${flow.title}: from every state, every event does what the table says on the real code`, () => {
      const states = reach(flow as never) as Map<string, string[]>;
      const f = flow as unknown as { initial: string; read(c: readonly string[]): string; comment(e: string): string; events: readonly string[]; moves: readonly { from: string; event: string; to: string }[] };
      assert.equal(f.read([]), f.initial);
      for (const [state, comments] of states) {
        assert.equal(f.read(comments), state, `the comments that should reach "${state}" read as another state`);
        for (const event of f.events) {
          const expected = f.moves.find((move) => move.from === state && move.event === event)?.to ?? state;
          assert.equal(f.read([...comments, f.comment(event)]), expected, `"${event}" from "${state}"`);
        }
      }
      const known = new Set(f.moves.flatMap((move) => [move.from, move.to]));
      assert.deepEqual([...known].filter((state) => !states.has(state)), [], "a state no event reaches");
    });
  }

  test("the page in docs/ is the one the table draws", () => {
    assert.equal(readFileSync(join(import.meta.dirname, "..", "..", "..", "docs", "design-review-flow.md"), "utf8"), page(), "redraw it: node runtime/test/design/flow-model.ts > docs/design-review-flow.md");
  });
});
