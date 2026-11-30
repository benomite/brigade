// #4607: a PR runs only the CI its diff needs; Windows and the full matrix stay on `main`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const RACINE = join(import.meta.dirname, "../../..");
const lire = (nom: string): string => readFileSync(join(RACINE, ".github/workflows", nom), "utf8");

test("the Windows suite runs on main and on demand, never on a PR", () => {
  const on = /^on:\n((?: {2}.*\n|\n)*)/m.exec(lire("runtime-windows.yml"))?.[1] ?? assert.fail("no `on:` block");
  assert.doesNotMatch(on, /pull_request/);
  assert.match(on, /push:\n {4}branches:\n {6}- main/);
});

test("the shards and the type checks of a PR come from the diff's plan, and main plays them all", () => {
  const tests = lire("tests.yml");
  assert.match(tests, /matrix: \$\{\{ fromJSON\(needs\.plan\.outputs\.tests\) \}\}/);
  assert.match(tests, /matrix: \$\{\{ fromJSON\(needs\.plan\.outputs\.types\) \}\}/);
  assert.equal((tests.match(/"zone":"runtime","of":16,"part":/g) ?? []).length, 16, "main plays the 16 runtime shards");
  assert.equal((tests.match(/"zone":"app","of":3,"part":/g) ?? []).length, 3, "main plays the 3 app shards");
  assert.match(tests, /case "\$\{\{ needs\.tests\.result \}\}" in success\|skipped\)/);
});

test("a PR that only changes docs/ plays no test shard", () => {
  assert.match(lire("tests.yml"), /changes\.filter\(Boolean\)\.every\(\(c\) => c\.startsWith\("docs\/"\)\)/);
});

test("every push to epic/** plays the whole suite, a newer push cancels the older run (#4922)", () => {
  const yml = lire("tests.yml");
  const on = /^on:\n((?: {2}.*\n|\n)*)/m.exec(yml)?.[1] ?? assert.fail("no `on:` block");
  assert.match(on, /push:\n {4}branches: \[main, "epic\/\*\*"\]/);
  assert.match(on, /pull_request:\n {4}branches: \[main, "epic\/\*\*"\]/, "a PR on an epic keeps its planned CI");
  // The plan and the tests step only narrow on `pull_request`: a push gets all the shards.
  assert.match(yml, /if \[ "\$EVENEMENT" != pull_request \]; then\n\s+echo 'tests=/);
  assert.match(yml, /regle="tout"\n\s+if \[ "\$EVENEMENT" = pull_request \]/);
  assert.match(yml, /group: tests-\$\{\{ github\.ref == 'refs\/heads\/main' && github\.sha \|\| github\.ref \}\}/);
  assert.match(yml, /cancel-in-progress: \$\{\{ github\.ref != 'refs\/heads\/main' \}\}/);
  assert.match(yml, /epic\/\*\*: one group per branch/);
});

test("the workflow header says how to read an epic branch's result through the API (#4922)", () => {
  const entete = lire("tests.yml").split("\nname: tests")[0] ?? assert.fail("no header");
  assert.match(entete, /commits\/<sha de tête de epic\/<n>>\/check-runs/);
  assert.match(entete, /tests runtime \(i\/16\)/);
});

test("Windows does not run on epic/** (#4922)", () => {
  assert.doesNotMatch(lire("runtime-windows.yml"), /epic/);
});
