import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

import { ENV_ENFANT } from "../outils.ts";
import { posixOnly } from "./plateforme.ts";
import { compterLesImages, DUREES, environnement, etatDuPoste, fichiersDeTest, GARDE_MS, laissesEntre, PAR_TEST_MS, part, PART_MAX, plan, PRECHARGE, tranches, type Morceau } from "./windows.ts";

// Le workflow qui joue les parts sous Windows, tel que le dépôt le porte.
const WORKFLOW = readFileSync(join(import.meta.dirname, "../../../.github/workflows/runtime-windows.yml"), "utf8");

// Ce que le garde laisse au job, une fois la part coupée : le checkout et node avant elle, le rapport et
// les annotations après.
const MARGE_MS = 2 * 60_000;

test("the part's guard falls before the job's cap, which cuts it with no annotation (#2406)", () => {
  const plafond = Number(/^\s*timeout-minutes:\s*(\d+)\s*$/m.exec(WORKFLOW)?.[1]);
  assert.ok(plafond > 0, "runtime-windows.yml gives the job no timeout-minutes");
  assert.ok(GARDE_MS + MARGE_MS <= plafond * 60_000, `the guard (${GARDE_MS / 60_000} min) leaves the job (${plafond} min) less than ${MARGE_MS / 60_000} min`);
});

test("the checkout of a part leaves out docs/captures/, whose extraction ate the margin the guard leaves the job (#3680)", () => {
  const checkout = /- uses: actions\/checkout@v\d+\n((?: {8}.*\n)*)/.exec(WORKFLOW)?.[1] ?? assert.fail("runtime-windows.yml has no checkout");
  assert.match(checkout, /^\s*sparse-checkout-cone-mode:\s*false\s*$/m);
  const motifs = /sparse-checkout: \|\n((?: {12}.*\n)+)/.exec(checkout)?.[1]?.split("\n").map((ligne) => ligne.trim()).filter(Boolean);
  assert.deepEqual(motifs, ["/*", "!/docs/captures/"]);
});

test("the matrix plays every part the command and the check name count", () => {
  const parts = /^\s*part:\s*\[([^\]]*)\]/m.exec(WORKFLOW)?.[1]?.split(",").map((p) => Number(p.trim()));
  const commande = Number(/--part \$\{\{ matrix\.part \}\}\/(\d+)/.exec(WORKFLOW)?.[1]);
  const nom = Number(/name: windows tests \(\$\{\{ matrix\.part \}\}\/(\d+)\)/.exec(WORKFLOW)?.[1]);
  assert.equal(nom, commande);
  assert.deepEqual(parts, Array.from({ length: commande }, (_, i) => i + 1));
});

const PARTS = Number(/--part \$\{\{ matrix\.part \}\}\/(\d+)/.exec(WORKFLOW)?.[1]);
const ordre = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// #5169 : chaque fichier est joué entier dans une part, ou en tranches 1/k … k/k, chacune dans une part à elle.
test("the parts play every test file once: whole in one part, or each of its slices in a part of its own (#5169)", () => {
  const tous = fichiersDeTest();
  const parts = Array.from({ length: PARTS }, (_, i) => part(tous, `${i + 1}/${PARTS}`));
  const ou = new Map<string, { part: number; tranche?: string }[]>();
  parts.forEach((morceaux, i) => morceaux.forEach((m) => ou.set(m.fichier, [...(ou.get(m.fichier) ?? []), { part: i + 1, tranche: m.tranche }])));
  assert.deepEqual([...ou.keys()].sort(ordre), tous);
  for (const [fichier, places] of ou) {
    if (places.length === 1 && places[0]!.tranche === undefined) continue;
    const k = places.length;
    assert.deepEqual(places.map((p) => p.tranche ?? "whole").sort(ordre), Array.from({ length: k }, (_, j) => `${j + 1}/${k}`).sort(ordre), fichier);
    assert.equal(new Set(places.map((p) => p.part)).size, k, `${fichier}: two of its slices in one part`);
  }
  const cuisine = ou.get("test/kitchen/kitchen.test.ts")!;
  assert.ok(cuisine.length > 1, "kitchen.test.ts, longer than a part's guard on Windows, is not cut into slices");
  // Ce que la part dit au garde des tests de ses tranches.
  assert.equal(tranches(parts[cuisine[0]!.part - 1]!), JSON.stringify({ "test/kitchen/kitchen.test.ts": cuisine[0]!.tranche }));
  assert.equal(tranches([{ fichier: "test/a.test.ts", minutes: 1 }]), undefined);
});

// #5169 : un fichier joué en tranches. Le garde des tests (test-hang-guard/garde.ts) ne déclare que les tests de
// la tranche : les autres ne sont ni joués ni dits sautés, et la somme des tranches joue chaque test une fois.
test("a file played in slices runs each of its tests in exactly one slice, and no slice reports a test skipped (#5169)", (t) => {
  const racine = mkdtempSync(join(tmpdir(), "tranches-"));
  t.after(() => rmSync(racine, { recursive: true, force: true }));
  mkdirSync(join(racine, "test"));
  writeFileSync(
    join(racine, "test/long.test.ts"),
    [
      'import { appendFileSync } from "node:fs";',
      'import { describe, it, test } from "node:test";',
      'const note = (nom) => appendFileSync(process.env.JOURNAL_DES_TESTS, nom + "\\n");',
      "for (let n = 0; n < 7; n++) test(`loop ${n}`, () => note(`loop ${n}`));",
      'test("parent", async (t) => { note("parent"); await t.test("child", () => note("child")); });',
      'describe("group", () => { it("in group a", () => note("in group a")); it("in group b", () => note("in group b")); });',
      'test("last", () => note("last"));',
      "",
    ].join("\n"),
  );
  const charger = pathToFileURL(join(import.meta.dirname, "../../test-hang-guard/charger.ts")).href;
  const jouer = (tranche: string | undefined) => {
    const journal = join(racine, `journal-${tranche?.replace("/", "-") ?? "entier"}.txt`);
    writeFileSync(journal, "");
    const r = spawnSync(process.execPath, ["--import", charger, "--test", "--test-reporter=tap", "--test-force-exit", "test/long.test.ts"], {
      cwd: racine,
      encoding: "utf8",
      env: { ...ENV_ENFANT, JOURNAL_DES_TESTS: journal, ...(tranche === undefined ? {} : { BRIGADE_TRANCHES: JSON.stringify({ "test/long.test.ts": tranche }) }) },
    });
    const sortie = r.stdout + r.stderr;
    assert.equal(r.status, 0, sortie);
    assert.match(sortie, /^# skipped 0$/m, sortie);
    return readFileSync(journal, "utf8").split("\n").filter(Boolean);
  };
  const entier = jouer(undefined);
  assert.equal(entier.length, 12);
  const k = 3;
  const joues = Array.from({ length: k }, (_, j) => jouer(`${j + 1}/${k}`));
  for (const tranche of joues) assert.ok(tranche.length > 0);
  assert.deepEqual(joues.flat().sort(ordre), entier.sort(ordre));
  assert.ok(joues.some((tranche) => tranche.includes("parent") && tranche.includes("child")), "a subtest runs with its parent");
});

// #5169 : la part d'un fichier se lisait à son rang dans la liste triée ; un fichier ajouté poussait kitchen.test.ts
// à côté d'un autre long, et la part passait le garde. Les longs se placent d'abord, d'après leur durée.
test("an added test file moves none of the longest files, which stay in parts of their own, each part under PART_MAX (#5169)", () => {
  const tous = fichiersDeTest();
  const longs = (parts: Morceau[][]) => new Map(parts.flatMap((morceaux, i) => morceaux.filter((m) => m.minutes >= 1).map((m) => [`${m.fichier} ${m.tranche ?? ""}`, i] as const)));
  const avant = longs(plan(tous, PARTS));
  assert.ok(avant.size >= 5, `the longest files: ${[...avant.keys()].join(", ")}`);
  assert.equal(new Set(avant.values()).size, avant.size, "two of the longest files share a part");
  for (const ajoutes of [1, 2, 3, 5, 8, 13, 40]) {
    const nouveaux = Array.from({ length: ajoutes }, (_, j) => [`test/0-new-${j}.test.ts`, `test/design/b-new-${j}.test.ts`, `test/kitchen/a-new-${j}.test.ts`, `test/zz-new-${j}.test.ts`][j % 4]!);
    const parts = plan([...tous, ...nouveaux].sort(ordre), PARTS);
    assert.deepEqual(longs(parts), avant, `${ajoutes} files added`);
    for (const [i, morceaux] of parts.entries()) {
      const minutes = morceaux.reduce((somme, m) => somme + m.minutes, 0);
      assert.ok(minutes <= PART_MAX, `part ${i + 1}/${PARTS} with ${ajoutes} files added: ${minutes.toFixed(1)} min`);
    }
  }
});

test("every file whose Windows duration is measured exists, or a moved long file would go back to one part", () => {
  const tous = fichiersDeTest();
  assert.deepEqual(Object.keys(DUREES).filter((f) => !tous.includes(f) || !existsSync(join(import.meta.dirname, "../..", f))), []);
});

// Sous Windows, un journal resté ouvert tient son répertoire : l'effacement de fin de test se reprend
// deux minutes avant d'échouer, et quatre tests de todo-base-rouge.test.ts ont mené la part 2 au-delà
// de son garde (#2421, #2425). Sous Linux le répertoire s'efface quand même : rien d'autre ne le voit.
test("every test file that opens a journal closes it, or Windows cannot remove its directory (#2425)", () => {
  const ouvre = new RegExp(["ouvrir", "Journal\\("].join(""));
  const racine = join(import.meta.dirname, "../..");
  const ouverts = fichiersDeTest().filter((f) => {
    const source = readFileSync(join(racine, f), "utf8");
    return ouvre.test(source) && !source.includes(".fermer()");
  });
  assert.deepEqual(ouverts, []);
});

// Un runner qui ne lance plus de process n'a pas de tasklist non plus : « none » cachait qu'on n'avait pas
// pu compter (#2482).
test("the processes left say unknown when tasklist could not run, not none", () => {
  const calme = compterLesImages('"System","4","Services","0","24 K"\r\n"node.exe","10","Console","1","40 000 K"\r\n');
  const charge = compterLesImages('"System","4","Services","0","24 K"\r\n"node.exe","10","Console","1","40 000 K"\r\n"bash.exe","12","Console","1","4 000 K"\r\n');
  assert.equal(laissesEntre(calme, calme), "none");
  assert.equal(laissesEntre(calme, charge), "bash.exe ×1");
  assert.equal(laissesEntre(calme, { illisible: "spawnSync tasklist EPERM" }), "unknown: tasklist failed (spawnSync tasklist EPERM)");
  assert.equal(laissesEntre({ illisible: "exit code 1" }, charge), "unknown: tasklist failed at the start of the part (exit code 1)");
});

// Ce que la part dit du poste à sa fin : de quoi lire, sans le journal du job, un runner qui a perdu son
// disque ou son répertoire temporaire (#2482).
test("the part says the free space of its disks and whether the temp dir is still writable", (t) => {
  const temporaire = mkdtempSync(join(tmpdir(), "brigade-poste-"));
  t.after(() => rmSync(temporaire, { recursive: true, force: true }));
  assert.match(etatDuPoste({ workspace: import.meta.dirname }, temporaire), /^workspace \d+\.\d GB free, temp dir writable$/);
  const absent = join(temporaire, "absent");
  assert.match(etatDuPoste({ workspace: absent }, absent), /^workspace unreadable \(.*ENOENT.*\), temp dir not writable \(.*ENOENT.*\)$/);
});

// #3847 : un test d'acceptation gelé qui lit une PR par `gh` se saute là où `gh` n'est pas connecté —
// le runner Windows en est un — par le garde que `npm test` précharge. La part le précharge de même :
// joué avec son préchargement, un tel fichier se saute au lieu de rougir la part. Le garde y reçoit la
// limite de `--test-timeout` plutôt que ses 30 s.
test("a part's preload skips a frozen acceptance test that reads GitHub where gh is logged out", { skip: posixOnly("a fake gh shell script") }, () => {
  const { scripts } = JSON.parse(readFileSync(join(import.meta.dirname, "../../package.json"), "utf8")) as { scripts: { test: string } };
  assert.ok(scripts.test.includes(PRECHARGE.join(" ")), `npm test does not preload ${PRECHARGE.join(" ")}`);
  const racine = mkdtempSync(join(tmpdir(), "part-gh-"));
  try {
    mkdirSync(join(racine, "test/acceptation-1"), { recursive: true });
    const fichier = join(racine, "test/acceptation-1/lit-une-pr.test.ts");
    writeFileSync(fichier, ['import { execFileSync } from "node:child_process";', 'import { test } from "node:test";', 'test("reads the PR", () => { execFileSync("gh", ["pr", "view", "1"]); });', ""].join("\n"));
    mkdirSync(join(racine, "bin"));
    writeFileSync(join(racine, "bin/gh"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(racine, "bin/gh"), 0o755);
    const r = spawnSync(process.execPath, [...PRECHARGE, "--test", "--test-force-exit", fichier], {
      cwd: join(import.meta.dirname, "../.."),
      encoding: "utf8",
      env: { ...environnement({ ...ENV_ENFANT }, undefined), PATH: `${join(racine, "bin")}:${dirname(process.execPath)}:/usr/bin:/bin` },
    });
    const sortie = r.stdout + r.stderr;
    assert.equal(r.status, 0, sortie);
    assert.match(sortie, /﹣ reads the PR \(.*# gh is missing or logged out/);
  } finally {
    rmSync(racine, { recursive: true, force: true });
  }
  assert.equal(environnement({}, undefined).BRIGADE_TEST_TIMEOUT_MS, PAR_TEST_MS);
  assert.equal(environnement({ BRIGADE_TEST_TIMEOUT_MS: "1000" }, undefined).BRIGADE_TEST_TIMEOUT_MS, "1000");
});
