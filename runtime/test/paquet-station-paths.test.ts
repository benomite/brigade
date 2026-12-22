// The station package must be republished when anything it carries changes (#5074): every repository
// folder `construire.ts` copies into the package is in the `paths` that start `publier-station`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";

const RACINE = join(import.meta.dirname, "../..");
const RUNTIME = join(RACINE, "runtime");
const construire = readFileSync(join(RUNTIME, "paquet/construire.ts"), "utf8");
const workflow = readFileSync(join(RACINE, ".github/workflows/publier-station.yml"), "utf8");

const paths = [...(/^on:[\s\S]*?\n {4}paths:\n((?: {6}- .*\n)+)/m.exec(workflow)?.[1] ?? "").matchAll(/- "([^"]+)"/g)].map((m) => m[1] ?? "");

// Folders (or files) of the repository outside runtime/ that the package carries.
function porte(): string[] {
  const dossiers = new Set<string>();
  for (const [, args = ""] of construire.matchAll(/(?:readdirSync|cpSync)\(join\(RACINE((?:, "[^"]+")+)\)/g)) {
    dossiers.add([...args.matchAll(/"([^"]+)"/g)].map((m) => m[1]).join("/"));
  }
  const vus = new Set<string>();
  const suivre = (fichier: string) => {
    for (const [, cible = ""] of readFileSync(fichier, "utf8").matchAll(/(?:from|import\()\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const chemin = resolve(dirname(fichier), cible);
      if (chemin.startsWith(join(RUNTIME, "src") + sep) || vus.has(chemin)) continue;
      vus.add(chemin);
      dossiers.add(relative(RACINE, chemin));
      suivre(chemin);
    }
  };
  const parcourir = (repertoire: string) => {
    for (const e of readdirSync(repertoire, { withFileTypes: true })) {
      const chemin = join(repertoire, e.name);
      if (e.isDirectory()) parcourir(chemin);
      else if (/\.[cm]?[jt]s$/.test(e.name)) suivre(chemin);
    }
  };
  parcourir(join(RUNTIME, "src"));
  return [...dossiers];
}

const couvert = (chemin: string) =>
  paths.some((p) => p === chemin || (p.endsWith("/**") && (chemin + "/").startsWith(p.slice(0, -2))));

test("the publication paths are read from the workflow", () => {
  assert.ok(paths.includes("runtime/src/**"));
});

test("every folder of the repository the station package carries starts its publication", () => {
  const portes = porte().filter((d) => !d.startsWith("runtime/"));
  assert.ok(portes.includes("agents/kitchen"));
  for (const dossier of portes) assert.ok(couvert(dossier), `${dossier} is in the package but not in the paths of publier-station.yml`);
});

test("the display script the proof reads at run time is inside runtime/src, which the package carries", () => {
  const lu = /join\(import\.meta\.dirname, "([^"]*with-display\.sh)"\)/.exec(readFileSync(join(RUNTIME, "src/bac-a-sable/proof-run.ts"), "utf8"))?.[1] ?? "";
  const chemin = resolve(RUNTIME, "src/bac-a-sable", lu);
  assert.ok(chemin.startsWith(join(RUNTIME, "src") + sep), `${chemin} is outside runtime/src: the station package would not carry it`);
  assert.ok(readFileSync(chemin, "utf8").length > 0);
});
