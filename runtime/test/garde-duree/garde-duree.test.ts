import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXCEPTIONS } from "./exceptions.ts";
import { modeDemande, texteDesEchecs } from "./reporteur.ts";
import { chemin, gardesDuDepot, gardesDuFichier, jugerLesDurees, jugerLesGardes, fichiersDeTest, fichiersDuTitre, lignesChangees, racineDuRuntime, testTouche, valeur, verdict } from "./regle.ts";

test("aucune garde de plus de 2 s hors de la liste d'exceptions, et aucune exception de garde périmée", () => {
  const lus = new Set(fichiersDeTest().map((f) => chemin(racineDuRuntime, f)));
  const fautes = jugerLesGardes(gardesDuDepot(), EXCEPTIONS, lus);
  assert.deepEqual(fautes, []);
});

test("les exceptions sont uniques : une ligne par fautif", () => {
  const cles = EXCEPTIONS.map((e) => JSON.stringify(e));
  assert.equal(new Set(cles).size, cles.length);
});

test("valeur lit un littéral ou un produit de littéraux, rien d'autre", () => {
  assert.equal(valeur("60_000"), 60000);
  assert.equal(valeur("2 * 60 * 1000"), 120000);
  assert.equal(valeur("DELAI"), null);
  assert.equal(valeur("a * 5"), null);
});

test("une garde jusqua de 5000 ms est nommée avec son fichier et sa valeur", () => {
  const texte = `test("x", async () => {\n  await jusqua(() => fini(), 5000);\n});`;
  const fautes = jugerLesGardes(gardesDuFichier(texte, "test/x.test.ts"), [], new Set(["test/x.test.ts"]));
  assert.equal(fautes.length, 1);
  assert.match(fautes[0] ?? "", /test\/x\.test\.ts:2 : garde jusqua\(…, 5000\) = 5000 ms, la limite est 2000 ms/);
});

test("jusqua à plusieurs lignes, timeout et plafond littéraux sont vus ; 2000 ms et les commentaires ne le sont pas", () => {
  const texte = [
    "await jusqua(",
    "  () => lire(a, b),",
    "  2_500,",
    ");",
    "const options = { timeout: 60_000, plafond: 2000 };",
    "// timeout: 90_000",
    "await jusqua(() => ok(), 1500);",
  ].join("\n");
  const gardes = gardesDuFichier(texte, "test/y.test.ts").map((g) => g.garde);
  assert.deepEqual(gardes, ["jusqua(…, 2_500)", "timeout: 60_000"]);
});

test("une exception dont la garde a disparu est dite périmée", () => {
  const fautes = jugerLesGardes([], [{ file: "test/y.test.ts", garde: "timeout: 60_000" }], new Set(["test/y.test.ts"]));
  assert.equal(fautes.length, 1);
  assert.match(fautes[0] ?? "", /périmée.*timeout: 60_000.*test\/y\.test\.ts/);
});

const joues = (...f: string[]) => new Set(f);

test("un test de 3 s hors liste est nommé avec son fichier, sa durée et la limite de 2 s", () => {
  const fautes = jugerLesDurees([{ fichiers: ["test/z.test.ts"], test: "attend trois secondes", ms: 3010 }], [], joues("test/z.test.ts"));
  assert.equal(fautes.length, 1);
  assert.match(fautes[0] ?? "", /test\/z\.test\.ts.*attend trois secondes.*3010 ms.*2000 ms/);
});

test("un test de plus de 2 s qui est listé passe ; le même test disparu rend l'exception périmée", () => {
  const exception = { file: "test/z.test.ts", test: "lent" };
  assert.deepEqual(jugerLesDurees([{ fichiers: ["test/z.test.ts"], test: "lent", ms: 5000 }], [exception], joues("test/z.test.ts")), []);
  assert.deepEqual(jugerLesDurees([{ fichiers: ["test/z.test.ts"], test: "lent", ms: 300 }], [exception], joues("test/z.test.ts")), []);
  const disparu = jugerLesDurees([], [exception], joues("test/z.test.ts"));
  assert.equal(disparu.length, 1);
  assert.match(disparu[0] ?? "", /périmée.*lent.*test\/z\.test\.ts/);
});

test("un test sauté ici mais encore écrit dans son fichier ne rend pas son exception périmée", () => {
  const exception = { file: "test/z.test.ts", test: "lent" };
  assert.deepEqual(jugerLesDurees([], [exception], joues("test/z.test.ts"), () => true), []);
});

test("une suite partielle ne juge pas les exceptions des fichiers qu'elle n'a pas joués", () => {
  assert.deepEqual(jugerLesDurees([], [{ file: "test/b.test.ts", test: "lent" }], joues("test/a.test.ts")), []);
});

test("le fichier d'un test se retrouve par son titre, même bâti", () => {
  const sources = new Map([
    ["test/a.test.ts", 'test("le titre exact de ce test, qui est long", () => {});'],
    ["test/b.test.ts", "for (const m of mots) test(`${m} : sa sortie ne porte aucun mot du glossaire`, () => {});"],
  ]);
  assert.deepEqual(fichiersDuTitre("le titre exact de ce test, qui est long", sources), ["test/a.test.ts"]);
  assert.deepEqual(fichiersDuTitre("`status` : sa sortie ne porte aucun mot du glossaire", sources), ["test/b.test.ts"]);
  assert.deepEqual(fichiersDuTitre("un titre que personne n'a écrit nulle part ici", sources), []);
});

test("un titre bâti est rendu au fichier de son plus long bout, en tête ou en queue, écrit en échappé ou non", () => {
  const sources = new Map([
    ["test/a.test.ts", "test(`un début de titre partagé par deux, puis ${x}`, () => {}); test('l\\'apostrophe d\\'un titre échappé, puis ${y}', () => {});"],
    ["test/b.test.ts", "test(`${x} puis une queue un peu plus longue que la tête`, () => {});"],
    ["test/c.test.ts", "test(`un début de titre partagé par deux, ${x}`, () => {});"],
  ]);
  assert.deepEqual(fichiersDuTitre("un début de titre partagé par deux, puis 3", sources), ["test/a.test.ts"]);
  assert.deepEqual(fichiersDuTitre("un début de titre partagé par deux, et autre chose", sources), ["test/a.test.ts", "test/c.test.ts"]);
  assert.deepEqual(fichiersDuTitre("un début de titre partagé par deux, puis 3 puis une queue un peu plus longue que la tête", sources), ["test/b.test.ts"]);
  assert.deepEqual(fichiersDuTitre("l'apostrophe d'un titre échappé, puis 4", sources), ["test/a.test.ts"]);
  // Moins de 20 caractères en commun : rien.
  assert.deepEqual(fichiersDuTitre("un début de tit · autre chose", sources), []);
  // Le même titre redemandé rend la même liste, que l'appelant peut changer sans toucher à la suivante.
  fichiersDuTitre("un début de titre partagé par deux, et autre chose", sources).push("test/z.test.ts");
  assert.deepEqual(fichiersDuTitre("un début de titre partagé par deux, et autre chose", sources), ["test/a.test.ts", "test/c.test.ts"]);
});

test("sur une PR, un test lent ajouté ou changé échoue, nommé et chiffré ; un test lent inchangé est seulement rapporté", () => {
  const source = ['test("ancien lent", () => {', "  a();", "});", 'test("neuf lent", () => {', "  b();", "});"].join("\n");
  const diff = ["+++ b/test/z.test.ts", "@@ -4,0 +4,3 @@"].join("\n");
  const changees = lignesChangees(diff);
  assert.deepEqual([...(changees.get("test/z.test.ts") ?? [])], [4, 5, 6]);
  const touche = (m: { test: string }) => testTouche(m.test, source, changees.get("test/z.test.ts")!);
  const mesures = [
    { fichiers: ["test/z.test.ts"], test: "ancien lent", ms: 4000 },
    { fichiers: ["test/z.test.ts"], test: "neuf lent", ms: 3010 },
  ];
  const { echecs, rapport } = verdict(mesures, [], joues("test/z.test.ts"), () => true, { genre: "pr", touche });
  assert.equal(echecs.length, 1);
  assert.match(echecs[0] ?? "", /neuf lent.*3010 ms.*2000 ms/);
  assert.equal(rapport.length, 1);
  assert.match(rapport[0] ?? "", /ancien lent.*4000 ms/);
});

test("sur une PR, changer le corps d'un test lent le rend jugé", () => {
  const source = ['test("lent", () => {', "  a();", "});", 'test("autre", () => {});'].join("\n");
  assert.equal(testTouche("lent", source, new Set([2])), true);
  assert.equal(testTouche("autre", source, new Set([2])), false);
});

test("sur main, les tests de plus de 2 s sont rapportés avec leur durée et rien n'échoue ; sans mode, tout échoue", () => {
  const mesures = [{ fichiers: ["test/z.test.ts"], test: "lent", ms: 2500 }];
  const main = verdict(mesures, [], joues("test/z.test.ts"), () => true, { genre: "main" });
  assert.deepEqual(main.echecs, []);
  assert.equal(main.rapport.length, 1);
  assert.match(main.rapport[0] ?? "", /lent.*2500 ms/);
  const strict = verdict(mesures, [], joues("test/z.test.ts"), () => true, { genre: "strict" });
  assert.equal(strict.echecs.length, 1);
  assert.deepEqual(strict.rapport, []);
});

test("sur la PR qui fusionne main dans une épopée, un test lent venu de main est rapporté, un test que l'épopée change échoue", (t) => {
  const depot = mkdtempSync(join(tmpdir(), "garde-duree-"));
  t.after(() => rmSync(depot, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: depot, encoding: "utf8" }).trim();
  const ecrire = (lignes: string[]) => writeFileSync(join(depot, "test/z.test.ts"), [...lignes, ""].join("\n"));
  const souche = ['test("de l\'épopée", () => {', "  a();", "});"];
  const changee = ['test("de l\'épopée", () => {', "  a2();", "});"];
  const deMain = ['test("venu de main", () => {', "  m();", "});"];
  git("init", "-q", "-b", "main");
  mkdirSync(join(depot, "test"));
  ecrire(souche);
  git("add", ".");
  git("commit", "-qm", "souche");
  git("checkout", "-qb", "epic");
  ecrire(changee);
  git("commit", "-qam", "l'épopée change son test");
  git("checkout", "-q", "main");
  ecrire([...souche, ...deMain]);
  git("commit", "-qam", "main gagne un test");
  git("update-ref", "refs/remotes/origin/main", "main");
  git("checkout", "-q", "epic");
  git("checkout", "-qb", "fusion");
  git("merge", "-q", "--no-edit", "main");
  const sources = new Map([["test/z.test.ts", [...changee, ...deMain, ""].join("\n")]]);
  const mesures = [
    { fichiers: ["test/z.test.ts"], test: "venu de main", ms: 2100 },
    { fichiers: ["test/z.test.ts"], test: "de l'épopée", ms: 2100 },
  ];
  const jugeSur = (base: string) => verdict(mesures, [], joues("test/z.test.ts"), () => true, modeDemande(sources, depot, { BRIGADE_DUREE_MODE: "pr", BRIGADE_DUREE_BASE: base }));
  // La PR de fusion, de base la tête de l'épopée : le test venu de main est dans son diff, mais main l'a déjà.
  const fusion = jugeSur("epic");
  assert.deepEqual(fusion.echecs, []);
  assert.match(fusion.rapport.join("\n"), /venu de main.*2100 ms/);
  // Une base d'avant le changement de l'épopée : son test à elle échoue, celui de main reste rapporté.
  const depuisLaSouche = jugeSur("epic^1");
  assert.equal(depuisLaSouche.echecs.length, 1);
  assert.match(depuisLaSouche.echecs[0] ?? "", /de l'épopée.*2100 ms/);
  assert.match(depuisLaSouche.rapport.join("\n"), /venu de main.*2100 ms/);
});

test("l'échec de la garde de durée nomme le remède : exceptions.ts, avec le titre exact (#5503)", () => {
  const lignes = texteDesEchecs(["test/x.test.ts : le test « lent » dure 3010 ms, la limite est 2000 ms"]);
  assert.match(lignes.join("\n"), /le test « lent » dure 3010 ms/);
  assert.match(lignes.at(-1) ?? "", /runtime\/test\/garde-duree\/exceptions\.ts/);
});
