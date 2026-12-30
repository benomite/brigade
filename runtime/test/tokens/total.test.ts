import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { tokensCommand } from "../../src/token-report/index.ts";

const run = (name: string, role: string, issue: number | null, at: number, tokens: number) => JSON.stringify({ run: name, at, role, issue, engine: "claude", tokens });

test("one call prints every token a project ever spent, runs with no ticket included, and when its first run was recorded", async () => {
  const root = mkdtempSync(join(tmpdir(), "total-"));
  mkdirSync(join(root, "kitchen", "shop"), { recursive: true });
  writeFileSync(join(root, "kitchen", "shop", "tokens.jsonl"), `${[run("1-a", "manager", null, 2000, 99), run("2-a", "cook", 4, 1000, 100), run("3-a", "pass", 4, 3000, 30)].join("\n")}\n`);
  let printed = "";
  const write = process.stdout.write;
  process.stdout.write = ((chunk: string) => ((printed += chunk), true)) as typeof process.stdout.write;
  try {
    assert.equal(await tokensCommand(root, ["shop", "--total"]), 0);
  } finally {
    process.stdout.write = write;
  }
  const zero = { cook: 0, pass: 0, manager: 0, supervisor: 0, closer: 0 };
  assert.deepEqual(JSON.parse(printed), { roles: { ...zero, cook: 100, pass: 30, manager: 99 }, total: 229, firstRunAt: "1970-01-01T00:00:01.000Z" });
});
