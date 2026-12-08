import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const SRC = join(import.meta.dirname, "..", "src");
const CODE = /\.(ts|js|cjs|css|html|sh)$/;
const COMMENT = /^\s*(\/\/|\/\*|\*|<!--|#(?!!))/;
const TICKET = /(?:\b(?:tickets?|issues?)\s+\d{3,5}\b|#\d{3,5}\b)/i;

test("no comment in app/src names a ticket number", () => {
  const found: string[] = [];
  for (const entry of readdirSync(SRC, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !CODE.test(entry.name) || entry.name === "tokens.css") continue;
    const file = join(entry.parentPath, entry.name);
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      if (COMMENT.test(line) && TICKET.test(line)) found.push(`${file.slice(SRC.length + 1)}:${i + 1}`);
    });
  }
  assert.deepEqual(found, [], `Comments name a ticket number. Delete the number: the history is in git, the comment says what the code does now.\n${found.join("\n")}`);
});
