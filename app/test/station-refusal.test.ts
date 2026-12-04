import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { forTheBar } from "../src/bar.ts";
import { lineOfTheRefusal } from "../src/station-refusal.ts";

const REASON = "no agent launched: on macOS every agent runs inside Claude Code's sandbox, and it is not usable — the probe could not conclude";
const station = (t: { after: (f: () => void) => void }, said: string) => {
  const root = mkdtempSync(join(tmpdir(), "station-refusal-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, "en-service"), said);
  return root;
};

test("a project the station refuses: one line and the station's reason", (t) => {
  const root = station(t, JSON.stringify({ version: "1.0.0", pid: 1, depuis: "x", servis: [], refuses: { mine: REASON }, causes: { mine: "sandbox-unusable" } }));
  assert.deepEqual(lineOfTheRefusal(root, "mine"), { line: "This computer's kitchen does not cook this project.", detail: REASON });
  assert.equal(lineOfTheRefusal(root, "other"), undefined);
});

test("a refusal that is lifted, or a file that cannot be read: no line", (t) => {
  assert.equal(lineOfTheRefusal(station(t, JSON.stringify({ version: "1.0.0", pid: 1, depuis: "x", servis: ["mine"], refuses: {} })), "mine"), undefined);
  assert.equal(lineOfTheRefusal(station(t, "{not json"), "mine"), undefined);
  assert.equal(lineOfTheRefusal(station(t, JSON.stringify({ refuses: { mine: "" } })), "mine"), undefined);
});

test("only a project cooked on this computer carries the refusal", (t) => {
  const root = station(t, JSON.stringify({ refuses: { mine: REASON, theirs: REASON } }));
  const configuration = { projets: [{ nom: "mine", depot: "o/mine" }, { nom: "theirs", depot: "o/theirs" }] } as unknown as Parameters<typeof forTheBar>[0];
  const shown = forTheBar(configuration, () => true, (name) => name === "mine", () => true, () => null, () => null, () => null, (name) => lineOfTheRefusal(root, name) ?? null).projets;
  assert.equal(shown[0]?.cuisineRefusee?.detail, REASON);
  assert.equal(shown[1]?.cuisineRefusee, undefined);
});
