// #4952: the line-limit tests run on every pull request that changes a file they count, on the result of merging it into its base.
// #4911 took app/src to 30,323 lines and `taille-de-app-src.test.ts` was not picked (it reads the folder, imports nothing, and the
// closure stops at product code); #4945: two merges, each green alone, took runtime/src/kitchen/ to 1,001 lines.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { git, repertoireTemporaire } from "../outils.ts";

const RACINE = join(import.meta.dirname, "../../..");
const SELECTION = join(RACINE, ".claude/brigade/tests-touches.mjs");
const APP_TEST = "app/test/taille-de-app-src.test.ts";
const APP_LIMIT = Number(/const LIMIT = ([\d_]+);/.exec(readFileSync(join(RACINE, APP_TEST), "utf8"))?.[1]?.replaceAll("_", ""));
const APP_HALF = Math.ceil(APP_LIMIT / 2);
const APP_HELPER = "app/test/helpers/code-lines.ts";
const ATTEINT_TEST = "runtime/test/kitchen/taille-du-code-atteint.test.ts";
const ATTEINT_HELPERS = ["runtime/test/kitchen/code-lines.ts", "runtime/test/services/services.ts"];
const KITCHEN_CEILING = Number(/^\s*kitchen: ([\d_]+),$/m.exec(readFileSync(join(RACINE, ATTEINT_TEST), "utf8"))?.[1]?.replaceAll("_", ""));
const SCRIPTS = [".claude/brigade/tests-touches.mjs", ".claude/brigade/taille-de-la-fusion.sh"];

function projet(t: TestContext): string {
  const racine = join(repertoireTemporaire(t), "projet");
  const poser = (fichier: string, contenu: string) => {
    mkdirSync(dirname(join(racine, fichier)), { recursive: true });
    writeFileSync(join(racine, fichier), contenu);
  };
  for (const reel of [APP_TEST, APP_HELPER, ATTEINT_TEST, ...ATTEINT_HELPERS, ...SCRIPTS]) {
    mkdirSync(dirname(join(racine, reel)), { recursive: true });
    copyFileSync(join(RACINE, reel), join(racine, reel));
  }
  // The size tests format the code with prettier: the project finds the runtime's or the app's, as `node_modules` is looked up from its parents.
  const modules = ["runtime", "app"].map((zone) => join(RACINE, zone, "node_modules")).find((dir) => existsSync(join(dir, "prettier")));
  if (modules) symlinkSync(modules, join(racine, "node_modules"));
  poser("runtime/test/decoy.test.ts", "");
  poser("app/test/decoy.test.ts", "");
  poser("app/test/decoy2.test.ts", "");
  poser("app/src/a.ts", "export const a = 1;\n");
  poser("runtime/src/kitchen/a.ts", "export const a = 1;\n");
  git(racine, "init", "-q", "-b", "main");
  git(racine, "add", "-A");
  git(racine, "commit", "-q", "-m", "projet d'essai");
  return racine;
}

function selection(racine: string, modifies: string[], ...options: string[]): string[] {
  return execFileSync("node", [SELECTION, "--souche", "HEAD", ...options], { cwd: racine, input: modifies.join("\n"), encoding: "utf8" }).split("\n").filter(Boolean);
}

const lignes = (n: number) => "export const x = 1;\n".repeat(n);

function livrer(racine: string, branche: string, fichier: string, n: number): void {
  git(racine, "checkout", "-q", "-b", branche, "main");
  mkdirSync(dirname(join(racine, fichier)), { recursive: true });
  writeFileSync(join(racine, fichier), lignes(n));
  git(racine, "add", "-A");
  git(racine, "commit", "-q", "-m", branche);
}

function fusion(racine: string, base: string) {
  // Not inside the outer `node --test`: its context would make the inner run report success.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  return spawnSync("bash", [".claude/brigade/taille-de-la-fusion.sh", base], { cwd: racine, encoding: "utf8", env });
}

test("a file under app/src picks the app size test, whatever else is selected; a file under runtime/src/ the reached-code test", (t) => {
  const racine = projet(t);
  assert.deepEqual(selection(racine, ["app/src/vue/new.ts"]), ["runtime rien", "app fichiers test/taille-de-app-src.test.ts"]);
  assert.deepEqual(selection(racine, ["app/src/mod.ts", "app/test/decoy.test.ts"]), ["runtime rien", "app fichiers test/decoy.test.ts test/taille-de-app-src.test.ts"]);
  assert.deepEqual(selection(racine, ["runtime/src/old/gone.ts"]), ["runtime fichiers test/kitchen/taille-du-code-atteint.test.ts", "app rien"]);
  assert.deepEqual(selection(racine, ["runtime/src/kitchen/mod.ts"]), ["runtime fichiers test/kitchen/taille-du-code-atteint.test.ts", "app rien"]);
  assert.deepEqual(selection(racine, ["docs/app.md"]), ["runtime rien", "app rien"]);
});

test("--compte lists only the tests that count a changed file", (t) => {
  const racine = projet(t);
  assert.deepEqual(selection(racine, ["app/src/mod.ts", "app/test/decoy.test.ts"], "--compte"), [APP_TEST]);
  assert.deepEqual(selection(racine, ["docs/app.md"], "--compte"), []);
});

test("two branches that each respect a limit and break it together turn the check red (app/src)", (t) => {
  const racine = projet(t);
  livrer(racine, "a", "app/src/a-big.ts", APP_HALF);
  livrer(racine, "b", "app/src/b-big.ts", APP_HALF);
  git(racine, "checkout", "-q", "a");
  const seule = fusion(racine, "main");
  assert.equal(seule.status, 0, `a alone is under the limit: ${seule.stdout}${seule.stderr}`);
  git(racine, "checkout", "-q", "b");
  git(racine, "update-ref", "refs/heads/base", "a");
  const ensemble = fusion(racine, "base");
  assert.notEqual(ensemble.status, 0, ensemble.stdout);
  assert.match(ensemble.stdout + ensemble.stderr, new RegExp(`app/src is ${2 * APP_HALF + 1} code lines, above ${APP_LIMIT}`));
});

test("two branches that each respect a service's ceiling and break it together turn the check red (runtime/src/kitchen/, #6443)", (t) => {
  const racine = projet(t);
  const half = Math.ceil(KITCHEN_CEILING / 2);
  livrer(racine, "a", "runtime/src/kitchen/a-big.ts", half);
  livrer(racine, "b", "runtime/src/kitchen/b-big.ts", half);
  git(racine, "update-ref", "refs/heads/base", "a");
  git(racine, "checkout", "-q", "b");
  const ensemble = fusion(racine, "base");
  assert.notEqual(ensemble.status, 0, ensemble.stdout);
  assert.match(ensemble.stdout + ensemble.stderr, new RegExp(`the service kitchen is ${2 * half + 1} code lines, ${2 * half + 1 - KITCHEN_CEILING} over its ceiling of ${KITCHEN_CEILING}`));
});

test("the check is green when the merge stays under the limit, and has nothing to play when no counted file changes", (t) => {
  const racine = projet(t);
  livrer(racine, "a", "app/src/a-big.ts", 100);
  livrer(racine, "b", "app/src/b-big.ts", 100);
  git(racine, "update-ref", "refs/heads/base", "a");
  git(racine, "checkout", "-q", "b");
  assert.equal(fusion(racine, "base").status, 0);
  livrer(racine, "c", "docs/page.md", 3);
  const rien = fusion(racine, "main");
  assert.equal(rien.status, 0);
  assert.match(rien.stdout, /aucun fichier compté/);
});

test("a global file changed alongside a counted one does not excuse the size tests: still red when the merge breaks the limit", (t) => {
  const racine = projet(t);
  assert.deepEqual(selection(racine, ["app/src/mod.ts", "app/package-lock.json"], "--compte"), [APP_TEST]);
  livrer(racine, "a", "app/src/a-big.ts", APP_HALF);
  livrer(racine, "b", "app/src/b-big.ts", APP_HALF);
  writeFileSync(join(racine, "app/package-lock.json"), "{}\n");
  git(racine, "add", "-A");
  git(racine, "commit", "-q", "-m", "lock");
  git(racine, "update-ref", "refs/heads/base", "a");
  const ensemble = fusion(racine, "base");
  assert.notEqual(ensemble.status, 0, ensemble.stdout);
  assert.match(ensemble.stdout + ensemble.stderr, new RegExp(`app/src is ${2 * APP_HALF + 1} code lines, above ${APP_LIMIT}`));
});
