import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const lire = (nom: string) => readFileSync(fileURLToPath(new URL(`../../../.github/workflows/${nom}`, import.meta.url)), "utf8");

test("publier-app-surveillant runs when publier-app completes, and only on failure or cancellation", () => {
  const w = lire("publier-app-surveillant.yml");
  assert.match(w, /workflow_run:\s*\n\s*workflows: \[publier-app\]\s*\n\s*types: \[completed\]/);
  assert.match(w, /conclusion == 'failure' \|\| github\.event\.workflow_run\.conclusion == 'cancelled'/);
});

test("publier-app-surveillant reruns a run whose job got no runner, once, and otherwise alerts", () => {
  const w = lire("publier-app-surveillant.yml");
  assert.match(w, /cancelled" and \(\(\.runner_name \/\/ ""\) == ""\)/);
  assert.match(w, /\[ "\$ATTEMPT" -eq 1 \]/);
  assert.match(w, /gh run rerun "\$RUN_ID" --failed/);
  assert.match(w, /gh issue (create|comment)/);
  assert.match(w, /actions: write/);
});
