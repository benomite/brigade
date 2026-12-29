import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { tokensCommand } from "../../src/token-report/index.ts";

const run = (name: string, role: string, issue: number | null, tokens: number) => JSON.stringify({ run: name, at: 1, role, issue, engine: "claude", tokens });

test("one call prints the split of every ticket of a project, retries included, runs with no ticket left out", async () => {
  const root = mkdtempSync(join(tmpdir(), "by-ticket-"));
  mkdirSync(join(root, "kitchen", "shop"), { recursive: true });
  writeFileSync(join(root, "kitchen", "shop", "tokens.jsonl"), `${[run("1-a", "cook", 4, 100), run("2-a", "cook", 4, 50), run("3-a", "pass", 4, 30), run("4-a", "cook", 9, 7), run("5-a", "manager", null, 99)].join("\n")}\n`);
  let printed = "";
  const write = process.stdout.write;
  process.stdout.write = ((chunk: string) => ((printed += chunk), true)) as typeof process.stdout.write;
  try {
    assert.equal(await tokensCommand(root, ["shop", "--by-ticket"]), 0);
  } finally {
    process.stdout.write = write;
  }
  const zero = { cook: 0, pass: 0, manager: 0, supervisor: 0, closer: 0 };
  assert.deepEqual(JSON.parse(printed), {
    4: { roles: { ...zero, cook: 150, pass: 30 }, total: 180 },
    9: { roles: { ...zero, cook: 7 }, total: 7 },
  });
});
