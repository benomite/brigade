// #4921: the tests `tests-touches.mjs` picks on a PR. Two misses broke a base on 30 November 2026: #4900 only added
// documents under docs/superpowers/ and `docs.test.ts` did not run; #4909 added an export to the phone's reader and
// `android.test.ts` did not run. The lists below are those of the two changes, played on a project that holds the real
// tests and the real files they read.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { git, repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

const RACINE = join(import.meta.dirname, "../../..");
const SELECTION = join(RACINE, ".claude/brigade/tests-touches.mjs");
const DOCS_TEST = "runtime/test/docs.test.ts";
const ANDROID_TEST = "app/test/packaging/android.test.ts";

// The list of #4900 (`git show --stat 806dfd2`).
const LISTE_4900 = ["docs/superpowers/plans/2026-11-29-app-design-and-review.md", "docs/superpowers/specs/2026-11-29-app-design-and-review-design.md"];
// The list of #4909 (`git show --stat 3cd3f24`).
const LISTE_4909 = [".brigade/know-how/4909.md", "app/android/web/sonde.html", "app/src/account/read-github-phone.ts", "app/test/read-github-phone.test.ts", "docs/app.md"];

// A project with the real tests, the real packager and the real phone reader, and a decoy test that reads nothing.
function projet(t: TestContext): { racine: string; souche: string } {
  const racine = join(repertoireTemporaire(t), "projet");
  const poser = (fichier: string, contenu: string) => {
    mkdirSync(dirname(join(racine, fichier)), { recursive: true });
    writeFileSync(join(racine, fichier), contenu);
  };
  for (const reel of [DOCS_TEST, ANDROID_TEST, "app/packaging/android.ts", "app/src/account/read-github-phone.ts", "app/test/read-github-phone.test.ts"]) {
    mkdirSync(dirname(join(racine, reel)), { recursive: true });
    copyFileSync(join(RACINE, reel), join(racine, reel));
  }
  poser("runtime/test/decoy.test.ts", "");
  poser("app/test/decoy.test.ts", "");
  poser("docs/superpowers/plans/old.md", "");
  poser("docs/app.md", "");
  git(racine, "init", "-q", "-b", "main");
  git(racine, "add", "-A");
  git(racine, "commit", "-q", "-m", "projet d'essai");
  return { racine, souche: git(racine, "rev-parse", "HEAD").trim() };
}

function selection(racine: string, souche: string, modifies: string[]): string[] {
  return execFileSync("node", [SELECTION, "--souche", souche], { cwd: racine, input: modifies.join("\n"), encoding: "utf8" }).split("\n").filter(Boolean);
}

test("the files of #4900, added under docs/superpowers/, pick runtime/test/docs.test.ts", (t) => {
  const { racine, souche } = projet(t);
  for (const fichier of LISTE_4900) {
    mkdirSync(dirname(join(racine, fichier)), { recursive: true });
    writeFileSync(join(racine, fichier), "");
  }
  assert.deepEqual(selection(racine, souche, LISTE_4900), ["runtime fichiers test/docs.test.ts", "app rien"]);
});

test("a file added in docs/design/, renamed or removed in docs/superpowers/ picks docs.test.ts; a page only edited does not", (t) => {
  const { racine, souche } = projet(t);
  mkdirSync(join(racine, "docs/design"), { recursive: true });
  writeFileSync(join(racine, "docs/design/new.md"), "");
  assert.match(selection(racine, souche, ["docs/design/new.md"])[0]!, /^runtime fichiers test\/docs\.test\.ts$/);
  // Removed: the file is gone from the disk.
  rmSync(join(racine, "docs/superpowers/plans/old.md"));
  assert.match(selection(racine, souche, ["docs/superpowers/plans/old.md"])[0]!, /docs\.test\.ts/);
  // Renamed: the new path is absent from the root.
  writeFileSync(join(racine, "docs/superpowers/plans/renamed.md"), "");
  assert.match(selection(racine, souche, ["docs/superpowers/plans/renamed.md"])[0]!, /docs\.test\.ts/);
  // Edited in place: it was already there, the test lists the same files.
  writeFileSync(join(racine, "docs/superpowers/plans/old.md"), "edited\n");
  assert.deepEqual(selection(racine, souche, ["docs/superpowers/plans/old.md"]), ["runtime rien", "app rien"]);
});

test("the files of #4909, with a new export in the phone's reader, pick app/test/packaging/android.test.ts", (t) => {
  const { racine, souche } = projet(t);
  const sortie = selection(racine, souche, LISTE_4909);
  assert.match(sortie[1]!, /^app fichiers .*packaging\/android\.test\.ts/);
  assert.match(selection(racine, souche, ["app/src/account/read-github-phone.ts"])[1]!, /packaging\/android\.test\.ts/);
});

test("a big diff of non-code files runs a bounded number of git commands (#5353)", { skip: posixOnly("the counting git is a #!/bin/sh script, which Windows cannot execute") }, (t) => {
  const { racine, souche } = projet(t);
  const modifies: string[] = [];
  for (let i = 0; i < 150; i++) {
    const fichier = `docs/captures/9/shot-${i}.png`;
    mkdirSync(dirname(join(racine, fichier)), { recursive: true });
    writeFileSync(join(racine, fichier), "");
    modifies.push(fichier);
  }
  // A `git` that counts its calls, ahead of the real one on the PATH.
  const faux = join(repertoireTemporaire(t), "faux-git");
  const journal = join(faux, "appels");
  mkdirSync(faux, { recursive: true });
  const vrai = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  writeFileSync(join(faux, "git"), `#!/bin/sh\necho x >> "${journal}"\nexec "${vrai}" "$@"\n`, { mode: 0o755 });
  execFileSync("node", [SELECTION, "--souche", souche], { cwd: racine, input: modifies.join("\n"), encoding: "utf8", env: { ...process.env, PATH: `${faux}:${process.env.PATH}` } });
  const appels = execFileSync("wc", ["-l", journal], { encoding: "utf8" }).trim().split(/\s+/)[0];
  assert.ok(Number(appels) <= modifies.length + 5, `${appels} git calls for ${modifies.length} files`);
});
