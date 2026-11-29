// A project whose know-how file is missing or empty shows an explicit empty state, not an error (#4239): the reading
// answers `vide: true` with no entry, whatever GitHub says of the per-ticket directory beside it. know-how-github.test.ts
// reads the same file through a fuller GitHub.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readTheKnowledge } from "../../../src/vue/know-how/know-how-github.ts";
import type { ClientOfThePriority } from "../../../src/priority.ts";

// A GitHub that gives one answer to every path it is asked.
const clientOf = (answer: { status: number; data: unknown }): ClientOfThePriority => ({ lire: async () => answer, ecrire: async () => ({ status: 500, data: {} }) });
const file = (text: string) => ({ status: 200, data: { type: "file", content: Buffer.from(text).toString("base64"), sha: "s1" } });

for (const [theCase, answer] of [
  ["a missing file (404)", { status: 404, data: { message: "Not Found" } }],
  ["an empty file", file("")],
  ["a file with section headings only", file("## Conventions\n\n## Pitfalls\n\n## Tools\n")],
] as const) {
  test(`${theCase} is an empty state, not an error`, async () => {
    const readOne = await readTheKnowledge(clientOf(answer), "chef/parade", "main");
    assert.equal(readOne.vide, true);
    assert.deepEqual(readOne.entries, []);
  });
}
