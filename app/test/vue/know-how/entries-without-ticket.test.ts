// An entry that names no source ticket (#4239): it is edited without a ticket being invented for it, and removed with
// its one line. The rest of the parser and writer: entries.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { editEntry, parseKnowHow, removeEntry } from "../../../src/vue/know-how/entries.ts";

const FILE = ["# Know-how", "", "## Tools", "- Use `gh api` for rate limits (#310)", "- A tool nobody ticketed", ""].join("\n");

test("a line without ticket is edited and removed without inventing a ticket", () => {
  const without = parseKnowHow(FILE).find((e) => e.ticket === null);
  assert.ok(without);
  assert.ok(editEntry(FILE, without.line, "Reworded").split("\n").includes("- Reworded"));
  assert.ok(!removeEntry(FILE, without.line).includes("nobody ticketed"));
});
