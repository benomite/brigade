// The station's engine setting offers only the engines that really run (#5760): the Claude subscription. Codex, the Claude API key
// and a fallback engine are ignored by the cooks, so they are no choice: refused on write, dropped from an old file, never read.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINES, readSettingsOfTheStation, writeSettingsOfTheStation } from "../src/settings-of-the-station.ts";

const COMPUTED = { clone: "/st/clones", worktrees: "/st/worktrees" };
const inFolder = (run: (file: string) => void) => {
  const root = mkdtempSync(join(tmpdir(), "engine-setting-"));
  try { run(join(root, "station-reglages.json")); } finally { rmSync(root, { recursive: true, force: true }); }
};

test("the engines offered are the ones that run: the Claude subscription alone", () => {
  assert.deepEqual([...ENGINES], ["claude-subscription"]);
  inFolder((file) => {
    const read = readSettingsOfTheStation(file, COMPUTED);
    assert.ok(!("refus" in read));
    assert.equal(read.engine, "claude-subscription");
    assert.ok(!("fallbackEngine" in read) && !("apiKey" in read));
  });
});

test("an engine the cooks ignore is refused, naming it, and nothing is written", () => {
  inFolder((file) => {
    for (const engine of ["codex", "claude-api-key", "mistral"]) {
      const refused = writeSettingsOfTheStation(file, { engine });
      assert.deepEqual(refused, { refus: "nothing was changed: not an engine that runs", detail: `“${engine}”: the cooks run on claude-subscription only` });
    }
    assert.equal(existsSync(file), false);
    assert.ok("fait" in writeSettingsOfTheStation(file, { engine: "claude-subscription" }));
  });
});

test("an old file that kept Codex and a fallback reads as the subscription, and its next write drops them; the API key's file is gone", () => {
  inFolder((file) => {
    writeFileSync(file, JSON.stringify({ engine: "codex", fallbackEngine: "claude-api-key", clones: "/c" }));
    const read = readSettingsOfTheStation(file, COMPUTED);
    assert.ok(!("refus" in read));
    assert.deepEqual([read.engine, read.clones], ["claude-subscription", "/c"]);
    assert.ok("fait" in writeSettingsOfTheStation(file, { apiKey: "sk-ant-api03-xxxxxxxxxx" } as never));
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { clones: "/c" });
    assert.equal(existsSync(join(file, "..", "station-cle-api")), false);
  });
});
