import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const workflow = readFileSync(fileURLToPath(new URL("../../../.github/workflows/publier-app.yml", import.meta.url)), "utf8");

// The step's `run:` block, up to the next step.
function stepOf(name: string): string {
  const start = workflow.indexOf(`- name: ${name}`);
  assert.notEqual(start, -1, `publier-app.yml has no step “${name}”`);
  const next = workflow.indexOf("\n      - ", start + 1);
  return workflow.slice(start, next === -1 ? undefined : next);
}

test("publier-app's unsigned .dmg build tries again when it fails, so a passing runner hiccup does not block the release", () => {
  const step = stepOf("Construire le .dmg, non signé");
  assert.match(step, /for essai in 1 2 3; do\n\s*npm --prefix app run dist -- --version "\$\{TAG#app-v\}" --sortie "\$RUNNER_TEMP\/dist" && break\n/, "the build must run in a retry loop and stop at the first success (#5728)");
  assert.match(step, /\[ "\$essai" -lt 3 \] \|\| exit 1/, "the last failed attempt must fail the job, or a broken build would be published");
  assert.match(step, /sleep \$\(\(30 \* essai\)\)/, "wait between attempts");
});
