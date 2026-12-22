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

test("publier-app-surveillant never reruns a run older than the latest publier-app run of the branch", () => {
  const w = lire("publier-app-surveillant.yml");
  assert.match(w, /gh run list --workflow publier-app\.yml --branch "\$RUN_BRANCH" --limit 1 --json headSha/);
  const depasse = w.search(/if \[ -n "\$dernier_sha" \] && \[ "\$dernier_sha" != "\$RUN_SHA" \]; then\n\s*echo .*\n\s*exit 0/);
  assert.ok(depasse > 0, "a run overtaken by a newer one of its branch exits 0");
  assert.ok(depasse < w.search(/\n\s*gh run rerun/));
});

test("publier-app-surveillant does not alert for a run overtaken by a newer run of its branch, which publishes its change (#6202)", () => {
  const w = lire("publier-app-surveillant.yml");
  const depasse = w.search(/\[ "\$dernier_sha" != "\$RUN_SHA" \]; then\n\s*echo .*no alert.*\n\s*exit 0/);
  assert.ok(depasse > 0, "an overtaken run exits 0 without alerting");
  assert.ok(depasse < w.search(/\n\s*gh issue create/) && depasse < w.search(/\n\s*gh issue comment/));
});

test("publier-app-surveillant does not alert for a run the concurrency group cancelled before any job (#6043)", () => {
  const w = lire("publier-app-surveillant.yml");
  assert.match(w, /RUN_CONCLUSION: \$\{\{ github\.event\.workflow_run\.conclusion \}\}/);
  // The check comes before any rerun or alert: such a run has nothing to rerun, the next run publishes it.
  const sansJob = w.search(/if \[ "\$RUN_CONCLUSION" = cancelled \] && \[ "\$\(jq '\.jobs \| length' <<< "\$jobs"\)" -eq 0 \]; then\n\s*echo .*\n\s*exit 0/);
  assert.ok(sansJob > 0, "a cancelled run with no job exits 0 without alerting");
  assert.ok(sansJob < w.search(/\n\s*gh run rerun/) && sansJob < w.search(/\n\s*gh issue create/));
});

test("publier-app-surveillant's alert names every job that did not succeed, a timed-out one included (#6043)", () => {
  const w = lire("publier-app-surveillant.yml");
  assert.match(w, /liste=\$\(jq -r '\.jobs\[\] \| select\(\.conclusion != "success" and \.conclusion != "skipped"\)/);
});
