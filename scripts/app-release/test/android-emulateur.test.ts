import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("android.yml pins the emulator build instead of downloading the latest archive", () => {
  const workflow = readFileSync(fileURLToPath(new URL("../../../.github/workflows/android.yml", import.meta.url)), "utf8");
  assert.match(workflow, /^\s*emulator-build: \d+\s*$/m, "android-emulator-runner has no emulator-build: add one (a number from the emulator release notes) so the smoke test does not depend on the latest archive");
});
