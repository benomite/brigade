// A path list that decides something lists both sides of a rename (#5123, #5503).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const SRC = resolve(import.meta.dirname, "../src");

export function withoutNoRenames(source: string): string[] {
  return source.split("\n").filter((line) => /["']diff["']/.test(line) && /--name-only/.test(line) && !/--no-renames|--cached|--diff-filter/.test(line));
}

test("every `git diff --name-only` of runtime/src passes --no-renames", () => {
  const faults: string[] = [];
  for (const file of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts")) continue;
    for (const line of withoutNoRenames(readFileSync(join(SRC, file), "utf8"))) faults.push(`runtime/src/${file.replaceAll("\\", "/")}: ${line.trim()}`);
  }
  assert.deepEqual(faults, [], "git diff follows renames by config and lists only the new side: add \"--no-renames\" after \"--name-only\" wherever a path list decides something");
});

test("the check sees the old mistake", () => {
  assert.equal(withoutNoRenames('run("diff", "--name-only", "-z", range)').length, 1);
  assert.equal(withoutNoRenames('run("diff", "--name-only", "--no-renames", "-z", range)').length, 0);
});
