import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const lire = (nom: string) => readFileSync(fileURLToPath(new URL(`../../../.github/workflows/${nom}`, import.meta.url)), "utf8");

test("ticket-git-macos-surveillant runs when ticket-git-macos completes, and only on failure or cancellation", () => {
  const w = lire("ticket-git-macos-surveillant.yml");
  assert.match(w, /workflow_run:\s*\n\s*workflows: \[ticket-git-macos\]\s*\n\s*types: \[completed\]/);
  assert.match(w, /conclusion == 'failure' \|\| github\.event\.workflow_run\.conclusion == 'cancelled'/);
});

test("ticket-git-macos-surveillant reruns a job that got no runner, up to three attempts, and only the newest run of the branch", () => {
  const w = lire("ticket-git-macos-surveillant.yml");
  assert.match(w, /cancelled" and \(\(\.runner_name \/\/ ""\) == ""\)/);
  assert.match(w, /\[ "\$ATTEMPT" -lt 3 \]/);
  assert.match(w, /gh run list --workflow ticket-git-macos\.yml --branch "\$RUN_BRANCH" --limit 1 --json headSha/);
  assert.match(w, /\[ "\$dernier_sha" = "\$RUN_SHA" \]; then\n\s*if .*\n\s*gh run rerun "\$RUN_ID" --failed/);
  assert.match(w, /actions: write/);
});

test("ticket-git-macos-surveillant asks one fresh run of a push run that never got a runner in 3 attempts", () => {
  const w = lire("ticket-git-macos-surveillant.yml");
  assert.match(w, /elif \[ "\$RUN_EVENT" = "push" \]; then\n\s*gh workflow run ticket-git-macos\.yml --ref "\$RUN_BRANCH"/);
  assert.match(w, /RUN_EVENT: \$\{\{ github\.event\.workflow_run\.event \}\}/);
});
