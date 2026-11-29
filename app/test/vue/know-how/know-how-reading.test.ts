// The entries of the project know-how file, read through a bare GitHub (#4239): each comes back with its section and its
// source ticket. know-how-github.test.ts reads through a fuller GitHub.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readTheKnowledge } from "../../../src/vue/know-how/know-how-github.ts";
import type { ClientOfThePriority } from "../../../src/priority.ts";

const KNOWLEDGE = ["# Know-how", "", "## Conventions", "- Tests live next to the code (#101)", "- Identifiers are in French (#102)", "", "## Pitfalls", "- Never run the pass with a dirty tree (#205)", "", "## Tools", "- Use `gh api` for rate limits (#310)", "- A tool nobody ticketed", ""].join("\n");

test("every entry of the file comes back with its section and its source ticket", async () => {
  const client: ClientOfThePriority = {
    lire: async (path) => (path.includes("/contents/.brigade/know-how.md") ? { status: 200, data: { type: "file", content: Buffer.from(KNOWLEDGE).toString("base64"), sha: "s1" } } : { status: 404, data: {} }),
    ecrire: async () => ({ status: 500, data: {} }),
  };
  const readOne = await readTheKnowledge(client, "chef/parade", "main");
  assert.equal(readOne.vide, false);
  assert.deepEqual(
    readOne.entries.map((e) => [e.section, e.text, e.ticket]),
    [
      ["Conventions", "Tests live next to the code", 101],
      ["Conventions", "Identifiers are in French", 102],
      ["Pitfalls", "Never run the pass with a dirty tree", 205],
      ["Tools", "Use `gh api` for rate limits", 310],
      ["Tools", "A tool nobody ticketed", null],
    ],
  );
});
