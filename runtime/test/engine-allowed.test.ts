import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { claude } from "../src/engine/claude/claude.ts";
import type { AllowedEngines, Engine } from "../src/engine/index.ts";
import { enginesOfProject } from "../src/project-engines/index.ts";
import { engineSwitch } from "../src/engine/switch.ts";
import { launcherOf } from "../src/launch/kitchen-launch.ts";
import { readSettings } from "../src/shared/design/review-file.ts";
import { shownKitchenSettings } from "../src/shared/kitchen-settings-of-project.ts";
import { FAUX_BWRAP, repertoireTemporaire } from "./outils.ts";

const fake = (id: string): Engine => ({ ...claude, id, name: id, readQuotaEnd: (stream: string) => { const found = /out until (\d+)/.exec(stream); return found === null ? null : Number(found[1]); } });
const A = fake("A"), B = fake("B"), C = fake("C");

function station(settings: { engine?: string; fallbackEngine?: string }, run: (sw: ReturnType<typeof engineSwitch>) => void) {
  const dir = mkdtempSync(join(tmpdir(), "engine-allowed-"));
  try { run(engineSwitch({ engines: [A, B, C], settings: () => settings, file: join(dir, "quota.json"), now: () => 1_000 })); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const of = (sw: ReturnType<typeof engineSwitch>, declared: AllowedEngines) => enginesOfProject(sw, () => declared, [A, B, C]);
const id = (choice: ReturnType<ReturnType<typeof engineSwitch>["choose"]>) => ("waitUntil" in choice ? `wait ${choice.waitUntil}` : "blocked" in choice ? `blocked: ${choice.blocked}` : `${choice.engine.id}${choice.fallback ? " (fallback)" : ""}`);

test("a project that allows the station's main engine is cooked on it, and a project with no engines key keeps the station's choice", () => {
  station({ engine: "A", fallbackEngine: "B" }, (sw) => {
    assert.equal(id(sw.choose(["A"])), "A");
    assert.equal(id(sw.choose(["A", "B"])), "A");
    assert.equal(id(sw.choose(undefined)), "A");
  });
});

test("a project that forbids the main engine and allows the fallback is cooked on the fallback, while another project keeps the main engine", () => {
  station({ engine: "A", fallbackEngine: "B" }, (sw) => {
    assert.equal(id(sw.choose(["B"])), "B (fallback)");
    assert.equal(id(sw.choose()), "A");
    sw.observe("A", "out until 5000");
    assert.equal(id(sw.choose(["B"])), "B (fallback)");
    assert.deepEqual(sw.state(), { id: "B", fallback: true, until: 5000 });
  });
});

test("no allowed engine: the project waits and says why, naming the allowed engines; a third engine the station does not use is never started", () => {
  station({ engine: "A", fallbackEngine: "B" }, (sw) => {
    assert.match(id(sw.choose(["C"])), /^blocked: none of the station's engines is allowed/);
    assert.match(of(sw, ["C"]).waiting() ?? "", /the project allows C/);
    assert.equal(of(sw, undefined).waiting(), null);
    assert.equal(of(sw, ["A"]).waiting(), null);
    sw.observe("B", "out until 5000");
    assert.equal(id(sw.choose(["B"])), "wait 5000");
    assert.match(of(sw, ["B"]).waiting() ?? "", /^no agent of the project starts until 1970-01-01T00:00:05\.000Z: every engine it allows \(B\) is out of quota/);
    assert.equal(of(sw, ["A"]).waiting(), null);
  });
});

test("an engines value that is not a list of known engine ids stops the project's agents and says what is wrong; it never means any engine", () => {
  const malformed = readSettings('{"engines":"A"}');
  assert.ok(!("unreadable" in malformed) && typeof malformed.engines === "object" && "problem" in malformed.engines && malformed.engines.problem.includes('"engines" must be a list of engine ids'));
  const unknown = of(undefined as never, ["A", "Z"]).allowed() as { problem: string };
  assert.match(unknown.problem, /"Z", which is not an engine of Brigade \(A, B, C\)/);
  station({ engine: "A" }, (sw) => {
    assert.match(id(sw.choose(unknown)), /^blocked: .*"Z"/);
    assert.match(of(sw, unknown).waiting() ?? "", /^no agent of the project starts: .*"Z"/);
  });
});

test("Settings shows an engines row: the allowed engines, the default when there is no key, and the problem of a malformed one", () => {
  const rowOf = (text: string) => shownKitchenSettings({ settings: readSettings(text), tools: { tools: [], legacyHosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: null }).rows.find((one) => one.key === "engines");
  assert.equal(rowOf('{"engines":["claude","codex"]}')?.value, "claude, codex");
  assert.equal(rowOf("{}")?.value, "default: any engine");
  assert.match(rowOf(`{"engines":[1]}`)?.value ?? "", /must be a list of engine ids/);
});

const LINUX = { plateforme: "linux", existe: () => false, temporaire: () => "/tmp", versionDeClaude: () => null } as const;
const ROLES = ["cook", "pass", "manager", "supervisor"] as const;

for (const role of ROLES) {
  test(`the ${role}'s launch goes through the project's engine choice: the fallback when the main engine is forbidden, nothing when none is allowed`, (t) => {
    const dir = repertoireTemporaire(t);
    station({ engine: "A", fallbackEngine: "B" }, (sw) => {
      let allowed: AllowedEngines = ["B"];
      const launcher = launcherOf({ project: "demo", env: { HOME: join(dir, "home"), PATH: "/usr/bin:/bin", TMPDIR: dir, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: join(dir, "state") }, binary: "claude", engines: [A, B, C], switch: sw, allowed: enginesOfProject(sw, () => allowed, [A, B, C]).allowed, probes: LINUX, state: join(dir, "state"), clone: join(dir, "state", "clone"), worktrees: join(dir, "state", "wt"), hosts: () => [], portsFile: join(dir, "ports"), portOf: () => 9 });
      assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
      const calibration = { model: "sonnet", effort: "low" };
      assert.equal(launcher.launch(role, dir, false, calibration, "input").engine, "B");
      allowed = ["C"];
      assert.throws(() => launcher.launch(role, dir, false, calibration, "input"), /no agent launched: none of the station's engines is allowed/);
      allowed = { problem: "kitchen.json is wrong" };
      assert.throws(() => launcher.launch(role, dir, false, calibration, "input"), /no agent launched: kitchen.json is wrong/);
      allowed = undefined;
      assert.equal(launcher.launch(role, dir, false, calibration, "input").engine, "A");
    });
  });
}

test("at startup the station's engines are checked for their safeguards even while the project's kitchen.json has not been read yet", (t) => {
  const dir = repertoireTemporaire(t);
  const unsafe: Engine = { ...A, safeguards: {} };
  const sw = engineSwitch({ engines: [unsafe, B], settings: () => ({ engine: "A" }), file: join(dir, "quota.json"), now: () => 1_000 });
  const unread: AllowedEngines = { problem: "`.brigade/kitchen.json` has not been read yet" };
  const place = { project: "demo", env: { HOME: join(dir, "home"), PATH: "/usr/bin:/bin", TMPDIR: dir, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: join(dir, "state") }, binary: "claude", switch: sw, allowed: enginesOfProject(sw, () => unread, [unsafe, B]).allowed, probes: LINUX, state: join(dir, "state"), clone: join(dir, "state", "clone"), worktrees: join(dir, "state", "wt"), hosts: () => [], portsFile: join(dir, "ports"), portOf: () => 9 };
  const launcher = launcherOf(place);
  assert.match("refused" in launcher ? launcher.refused : "", /^no agent launched: engine A cannot supply the safeguard/);
});
