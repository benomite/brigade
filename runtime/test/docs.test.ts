// The links and the files of the docs: the install page and the docs index (#4062), the runtime pages (#4351), the specs
// and designs that someone reads (#4582), the README's way to the install page, and the settings table (#4162).
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { test } from "node:test";

const ROOT = resolve(import.meta.dirname, "../..");

test("le README renvoie vers docs/installation.md", () => {
  assert.match(readFileSync(join(ROOT, "README.md"), "utf8"), /\]\((\.\/)?docs\/installation\.md[^)]*\)/);
});

test("la première page du README dit ce que fait Brigade et mène à la licence, à la contribution, au signalement et à « Try it »", () => {
  const premiere = readFileSync(join(ROOT, "README.md"), "utf8").split("## Try it")[0]!;
  assert.match(premiere, /secure software factory/);
  assert.match(premiere, /\]\(LICENSE\)/);
  assert.match(premiere, /\]\(CONTRIBUTING\.md\)/);
  assert.match(premiere, /\]\(https:\/\/github\.com\/benomite\/brigade\/issues\/new\?template=bug_report\.yml\)/);
  assert.match(premiere, /\]\(#try-it\)/);
  assert.match(premiere, /!\[[^\]]*\]\(docs\/captures\/[^)]+\.png\)/);
});

test("every local image of the README points to a file that exists", () => {
  const texte = readFileSync(join(ROOT, "README.md"), "utf8");
  const images = [
    ...[...texte.matchAll(/<(?:img|source)\b[^>]*?\b(?:src|srcset)="([^"]+)"/g)].map((m) => m[1]!),
    ...[...texte.matchAll(/!\[[^\]]*\]\(\s*([^)\s]+)[^)]*\)/g)].map((m) => m[1]!),
  ].filter((chemin) => !/^(https?:|data:)/.test(chemin));
  assert.ok(images.length > 0, "the README has no local image");
  for (const chemin of images) assert.ok(existsSync(resolve(ROOT, chemin)), `README.md: missing image ${chemin}`);
});

const ancre = (titre: string): string =>
  titre.trim().toLowerCase().replace(/[`*_]/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").replace(/\s/g, "-");

test("every link of the install page and of the docs index points to a path that exists", () => {
  for (const fichier of ["docs/installation.md", "docs/index.md"]) {
    const texte = readFileSync(resolve(ROOT, fichier), "utf8");
    const liens = [...texte.matchAll(/\]\(\s*([^)\s]+)[^)]*\)/g)].map((m) => m[1]!);
    assert.ok(liens.length > 0, `${fichier} has no link`);
    for (const lien of liens) {
      if (/^(https?:|mailto:)/.test(lien)) continue;
      const [chemin, fragment] = lien.split("#");
      const cible = chemin ? resolve(ROOT, dirname(fichier), chemin) : resolve(ROOT, fichier);
      assert.ok(existsSync(cible), `${fichier}: broken link to ${lien}`);
      if (fragment && cible.endsWith(".md")) {
        const titres = readFileSync(cible, "utf8").split("\n").filter((l) => /^#{1,6}\s/.test(l)).map((l) => ancre(l.replace(/^#+\s/, "")));
        assert.ok(titres.includes(fragment), `${fichier}: no heading for the anchor in ${lien}`);
      }
    }
  }
});

test("every relative link of the pages of docs/runtime/ resolves", () => {
  const dossier = new URL("../../docs/runtime/", import.meta.url);
  const pages = readdirSync(dossier).filter((page) => page.endsWith(".md"));
  assert.ok(pages.includes("README.md"), "docs/runtime/README.md does not exist");
  for (const page of pages) {
    const texte = readFileSync(new URL(page, dossier), "utf8");
    const liens = [...texte.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!).filter((l) => !/^([a-z]+:|#|\/\/)/i.test(l));
    for (const lien of liens) {
      const cible = new URL(lien.split("#")[0] || ".", dossier);
      assert.ok(existsSync(cible), `${page}: broken link ${lien}`);
    }
  }
});

test("docs/reglages.md lists the settings the kitchen reads and none it no longer reads (#5701)", () => {
  const doc = readFileSync(join(ROOT, "docs/reglages.md"), "utf8");
  for (const key of ["paths", "proof", "judge", "reference", "epic"]) assert.match(doc, new RegExp(`^\\| \`${key}\` \\|`, "m"), `no row for \`${key}\` of a review of .brigade/kitchen.json`);
  for (const key of ["risk", "release", "design", "screens"]) assert.match(doc, new RegExp(`^\\| \`${key}\`[:\\s]`, "m"), `no translation row for the old key \`${key}\``);
  assert.doesNotMatch(doc, /^\| \`(?:risk|release|design|screens)\` \|/m, "an old key is described as a key to write");
  assert.match(doc, /translated on read/);
  assert.ok(doc.includes(".brigade/kitchen.json") && doc.includes(".brigade/tools.json"), "the two files the kitchen reads are not named");
  for (const key of ["closer.calibration", "closer.maxRemovedLines"]) assert.match(doc, new RegExp(`^\\| \`${key}\` \\|`, "m"), `no row for \`${key}\` of .claude/brigade/projet.json`);
  assert.doesNotMatch(doc, /nothing else at this level/);
  assert.match(doc, /base branch/i);
  assert.match(doc, /Settings/);
  assert.match(doc, /pull request/i);
});

// Specs and designs (#4582).
const FOLDERS = ["docs/superpowers", "docs/design"];

function files(folder: string, keep: (path: string) => boolean): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules" || entry.name === "captures") return [];
    const path = join(folder, entry.name);
    return entry.isDirectory() ? files(path, keep) : keep(path) ? [path] : [];
  });
}
const inFolders = (path: string): boolean => FOLDERS.some((folder) => relative(join(ROOT, folder), path).split(sep)[0] !== "..");

const held = FOLDERS.flatMap((folder) => files(join(ROOT, folder), () => true));
const docs = [...files(join(ROOT, "docs"), (path) => path.endsWith(".md") && !inFolders(path)), join(ROOT, "README.md"), join(ROOT, "CLAUDE.md")];
const readers = [
  ...docs,
  ...files(join(ROOT, ".github/workflows"), () => true),
  ...files(join(ROOT, "app/test"), (path) => path.endsWith(".ts")),
  ...files(join(ROOT, "runtime/test"), (path) => path.endsWith(".ts") && path !== import.meta.filename),
].map((path) => readFileSync(path, "utf8"));

test("every file left in docs/superpowers/ and docs/design/ is named by a doc, a workflow or a test that remains", () => {
  const unread = held.filter((path) => !readers.some((text) => text.includes(basename(path)))).map((path) => relative(ROOT, path));
  assert.deepEqual(
    unread,
    [],
    "Nothing names these files. Fix: add each one to docs/index.md by its file name, or delete it if no one reads it.",
  );
});

test("no relative link of a doc points into docs/superpowers/ or docs/design/ at a file that is gone", () => {
  const broken = [...docs, ...held.filter((path) => path.endsWith(".md"))].flatMap((doc) =>
    [...readFileSync(doc, "utf8").matchAll(/\]\(\s*([^)\s#]+)[^)]*\)/g)]
      .map((match) => match[1]!)
      .filter((link) => !/^[a-z]+:/i.test(link))
      .map((link) => resolve(dirname(doc), link))
      .filter((target) => inFolders(target) && !existsSync(target))
      .map((target) => `${relative(ROOT, doc)} → ${relative(ROOT, target)}`),
  );
  assert.deepEqual(broken, []);
});
