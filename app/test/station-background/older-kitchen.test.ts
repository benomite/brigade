import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { forTheBar } from "../../src/bar.ts";
import { FAILURE, lineOfTheOlderKitchen } from "../../src/station-background/replacement.ts";

const station = (t: { after: (f: () => void) => void }, running: string | undefined) => {
  const root = mkdtempSync(join(tmpdir(), "older-kitchen-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, FAILURE), JSON.stringify({ version: "1.5.1", essais: 1, ancienne: "1.4.5", pourquoi: "launchctl bootstrap: Input/output error" }));
  if (running !== undefined) writeFileSync(join(root, "en-service"), running.startsWith("{") ? running : JSON.stringify({ version: running, pid: 1 }));
  return root;
};

test("a failure that is still true: one short sentence, the technical reason in the detail", (t) => {
  const root = station(t, "1.4.5");
  assert.deepEqual(lineOfTheOlderKitchen(root, "1.5.1"), { line: "This computer's kitchen still runs 1.4.5. The update to 1.5.1 failed.", detail: "launchctl bootstrap: Input/output error" });
  assert.ok(existsSync(join(root, FAILURE)), "a failure that is true is kept");
});

test("a failure followed by a successful start: no line, and the old failure file is removed", (t) => {
  for (const running of ["1.5.1", "1.6.1"]) {
    const root = station(t, running);
    assert.equal(lineOfTheOlderKitchen(root, "1.5.1"), undefined, running);
    assert.ok(!existsSync(join(root, FAILURE)), running);
  }
});

test("a running version that cannot be read: the app does not claim that an old one runs, and keeps the file", (t) => {
  for (const running of [undefined, "{not json", JSON.stringify({ pid: 1 }), JSON.stringify({ version: "unknown" })]) {
    const root = station(t, running);
    assert.equal(lineOfTheOlderKitchen(root, "1.5.1"), undefined, String(running));
    assert.ok(existsSync(join(root, FAILURE)), String(running));
  }
});

test("a project cooked by a server never shows the line, whatever this computer's kitchen says", (t) => {
  const root = station(t, "1.4.5");
  const configuration = { projets: [{ nom: "mine", depot: "o/mine" }, { nom: "theirs", depot: "o/theirs" }] } as unknown as Parameters<typeof forTheBar>[0];
  const shown = forTheBar(configuration, () => true, (name) => name === "mine", () => true, () => null, () => lineOfTheOlderKitchen(root, "1.5.1") ?? null).projets;
  assert.equal(shown[0]?.cuisineAncienne?.line, "This computer's kitchen still runs 1.4.5. The update to 1.5.1 failed.");
  assert.equal(shown[1]?.cuisineAncienne, undefined);
});
