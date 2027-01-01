// The station's engine setting offers only the engines that really run (#5760, #5862): the Claude subscription, the Claude API key (#5859), Codex and the model endpoint (#6562).
// The key itself is never a setting: a stray `apiKey` is dropped on the next write.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINES, lacksOfEngine, readSettingsOfTheStation, rejectsWhatLacks, shownSettings, writeSettingsOfTheStation } from "../src/settings-of-the-station.ts";

const COMPUTED = { clone: "/st/clones", worktrees: "/st/worktrees" };
const inFolder = (run: (file: string) => void) => {
  const root = mkdtempSync(join(tmpdir(), "engine-setting-"));
  try { run(join(root, "station-reglages.json")); } finally { rmSync(root, { recursive: true, force: true }); }
};

test("the engines offered are the ones that run: the Claude subscription, the Claude API key, Codex and the model endpoint", () => {
  assert.deepEqual([...ENGINES], ["claude-subscription", "claude-api-key", "codex", "endpoint"]);
  inFolder((file) => {
    const read = readSettingsOfTheStation(file, COMPUTED);
    assert.ok(!("refus" in read));
    assert.equal(read.engine, "claude-subscription");
    assert.equal(read.fallbackEngine, null);
    assert.ok(!("apiKey" in read));
  });
});

test("an engine the cooks ignore is refused, naming it, and nothing is written", () => {
  inFolder((file) => {
    for (const engine of ["mistral"]) {
      const refused = writeSettingsOfTheStation(file, { engine });
      assert.deepEqual(refused, { refus: "nothing was changed: not an engine that runs", detail: `“${engine}”: the agents run on claude-subscription, claude-api-key, codex, endpoint only` });
    }
    assert.equal(existsSync(file), false);
    assert.ok("fait" in writeSettingsOfTheStation(file, { engine: "claude-subscription" }));
  });
});

test("an old file with an unknown fallback reads it as none, the API key engine is kept, and a stray key is dropped on the next write", () => {
  inFolder((file) => {
    writeFileSync(file, JSON.stringify({ engine: "claude-api-key", fallbackEngine: "mistral", clones: "/c" }));
    const read = readSettingsOfTheStation(file, COMPUTED);
    assert.ok(!("refus" in read));
    assert.deepEqual([read.engine, read.clones], ["claude-api-key", "/c"]);
    assert.ok("fait" in writeSettingsOfTheStation(file, { apiKey: "sk-ant-api03-xxxxxxxxxx" } as never));
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { engine: "claude-api-key", clones: "/c" });
    assert.equal(existsSync(join(file, "..", "station-cle-api")), false);
  });
});

const TWO = ["claude-subscription", "codex"];
const readTwo = (file: string) => readSettingsOfTheStation(file, COMPUTED, false, TWO) as { engine: string; fallbackEngine: string | null };

test("the fallback engine is one of the engines, different from the main one; anything else is refused and changes nothing", () => {
  inFolder((file) => {
    assert.ok("fait" in writeSettingsOfTheStation(file, { fallbackEngine: "codex" }, TWO));
    assert.deepEqual([readTwo(file).engine, readTwo(file).fallbackEngine], ["claude-subscription", "codex"]);
    const before = readFileSync(file, "utf8");
    for (const change of [{ fallbackEngine: "mistral" }, { fallbackEngine: "claude-subscription" }, { fallbackEngine: 3 as never }, { engine: "mistral", fallbackEngine: "codex" }]) {
      assert.ok("refus" in writeSettingsOfTheStation(file, { clones: "/other", ...change }, TWO), JSON.stringify(change));
      assert.equal(readFileSync(file, "utf8"), before);
    }
    assert.ok("fait" in writeSettingsOfTheStation(file, { engine: "codex", fallbackEngine: "claude-subscription" }, TWO));
    assert.deepEqual([readTwo(file).engine, readTwo(file).fallbackEngine], ["codex", "claude-subscription"]);
    assert.ok("fait" in writeSettingsOfTheStation(file, { fallbackEngine: null }, TWO));
    assert.equal(readTwo(file).fallbackEngine, null);
  });
});

test("with the one engine that runs today, no fallback can be chosen", () => {
  inFolder((file) => {
    assert.ok("refus" in writeSettingsOfTheStation(file, { fallbackEngine: "claude-subscription" }, ["claude-subscription"]));
    assert.equal(existsSync(file), false);
  });
});

test("choosing the saved fallback as the engine swaps them instead of refusing (#5862)", () => {
  inFolder((file) => {
    assert.ok("fait" in writeSettingsOfTheStation(file, { engine: "claude-subscription", fallbackEngine: "codex" }));
    assert.ok("fait" in writeSettingsOfTheStation(file, { engine: "codex" }));
    const read = readSettingsOfTheStation(file, COMPUTED);
    assert.ok(!("refus" in read));
    assert.equal(read.engine, "codex");
    assert.equal(read.fallbackEngine, "claude-subscription");
  });
});

test("an engine is offered wherever this computer supplies its three safeguards, whatever its platform; one it cannot is marked, and a change that names it is refused", () => {
  const unprobed = () => assert.fail("the CLI is not probed where isolation is missing anyway");
  const enclosed = lacksOfEngine("codex", () => true, () => "codex-cli 0.120.0");
  const bare = lacksOfEngine("codex", () => false, unprobed);
  const old = lacksOfEngine("codex", () => true, () => "codex-cli 0.40.0");
  for (const id of ENGINES) assert.equal(enclosed(id), null, id);
  for (const [id, name] of [["claude-subscription", "Claude (subscription)"], ["claude-api-key", "Claude (API key)"], ["codex", "Codex"], ["endpoint", "Model endpoint"]] as const) {
    assert.equal(bare(id), `engine ${name} cannot supply the safeguard "isolation": the agent is isolated to its project: it runs in the sandbox it is handed and loads no account, setting or memory beyond it`);
  }
  assert.match(old("codex") ?? "", /^engine Codex cannot supply the safeguard "network-filter"/);
  assert.equal(old("claude-subscription"), null);
  const shown = shownSettings({ engine: "codex" }, "/nowhere", old) as unknown as { engines: { id: string; lacks?: string }[] };
  assert.deepEqual(shown.engines.map(({ id, lacks }) => [id, lacks === undefined]), [["claude-subscription", true], ["claude-api-key", true], ["codex", false], ["endpoint", false]]);
  for (const change of [{ engine: "codex" }, { fallbackEngine: "codex" }]) assert.match(rejectsWhatLacks(change, bare)?.detail ?? "", /isolation/);
  assert.equal(rejectsWhatLacks({ engine: "claude-api-key", fallbackEngine: null }, old), null);
  assert.equal(rejectsWhatLacks({ engine: "codex" }, enclosed), null);
});
