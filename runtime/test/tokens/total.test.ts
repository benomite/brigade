import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { tokensCommand } from "../../src/token-report/index.ts";
import { ENV_GIT } from "../outils.ts";

const run = (name: string, role: string, issue: number | null, at: number, tokens: number) => JSON.stringify({ run: name, at, role, issue, engine: "claude", tokens });

const printedBy = async (root: string) => {
  let printed = "";
  const write = process.stdout.write;
  process.stdout.write = ((chunk: string | Uint8Array) => (typeof chunk === "string" ? ((printed += chunk), true) : write.call(process.stdout, chunk))) as typeof process.stdout.write;
  try {
    assert.equal(await tokensCommand(root, ["shop", "--total"]), 0);
  } finally {
    process.stdout.write = write;
  }
  return JSON.parse(printed);
};

const kitchenWithClone = (box: string[]) => {
  const root = mkdtempSync(join(tmpdir(), "total-"));
  const clone = join(root, "clone");
  mkdirSync(join(root, "kitchen", "shop"), { recursive: true });
  mkdirSync(clone);
  writeFileSync(join(root, "kitchen", "projects"), `shop owner/shop main CLONE=${clone}\n`);
  const git = (at: string, ...args: string[]) => execFileSync("git", ["-C", clone, ...args], { env: { ...ENV_GIT, GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } });
  git("2026-01-01T00:00:00Z", "init", "-q", "-b", "main");
  git("2026-01-01T00:00:00Z", "config", "user.email", "a@b.c");
  git("2026-01-01T00:00:00Z", "config", "user.name", "a");
  writeFileSync(join(clone, "CLAUDE.md"), "- **Doc produit** : `PRODUCT.md`\n");
  box.forEach((line, index) => {
    writeFileSync(join(clone, "PRODUCT.md"), `## Direction\n### Proof of concept\n- ${line} runs end to end\n`);
    const at = `2026-01-01T0${index + 1}:00:00Z`;
    git(at, "add", "-A");
    git(at, "commit", "-q", "--allow-empty", "-m", `step ${index}`);
  });
  git("2026-01-01T00:00:00Z", "update-ref", "refs/remotes/origin/main", "HEAD");
  writeFileSync(join(root, "kitchen", "shop", "tokens.jsonl"), `${run("1-a", "cook", 4, Date.parse("2026-01-01T00:30:00Z"), 10)}\n`);
  return root;
};

test("the time is read from the first run to the commit that checked the box, in hours", async () => {
  const printed = await printedBy(kitchenWithClone(["[ ]", "[x]", "[x]"]));
  assert.equal(printed.firstRunAt, "2026-01-01T00:30:00.000Z");
  assert.equal(printed.checkedAt, "2026-01-01T02:00:00.000Z");
  assert.equal(printed.hours, 1.5);
});

test("a box not checked yet has no time", async () => {
  const printed = await printedBy(kitchenWithClone(["[ ]", "[ ]"]));
  assert.deepEqual([printed.checkedAt, printed.hours], [null, null]);
});

test("one call prints every token a project ever spent, runs with no ticket included, and when its first run was recorded", async () => {
  const root = mkdtempSync(join(tmpdir(), "total-"));
  mkdirSync(join(root, "kitchen", "shop"), { recursive: true });
  writeFileSync(join(root, "kitchen", "shop", "tokens.jsonl"), `${[run("1-a", "manager", null, 2000, 99), run("2-a", "cook", 4, 1000, 100), run("3-a", "pass", 4, 3000, 30)].join("\n")}\n`);
  let printed = "";
  const write = process.stdout.write;
  process.stdout.write = ((chunk: string | Uint8Array) => (typeof chunk === "string" ? ((printed += chunk), true) : write.call(process.stdout, chunk))) as typeof process.stdout.write;
  try {
    assert.equal(await tokensCommand(root, ["shop", "--total"]), 0);
  } finally {
    process.stdout.write = write;
  }
  const zero = { cook: 0, pass: 0, manager: 0, supervisor: 0, closer: 0 };
  assert.deepEqual(JSON.parse(printed), { roles: { ...zero, cook: 100, pass: 30, manager: 99 }, total: 229, firstRunAt: "1970-01-01T00:00:01.000Z", checkedAt: null, hours: null });
});
