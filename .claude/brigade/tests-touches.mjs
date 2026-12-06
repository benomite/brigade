// Les tests que touche un changement (#1004) : les gates ne jouent que ceux-là.
// Usage : <fichiers modifiés, un par ligne> | node tests-touches.mjs   (chemins relatifs à la racine)
// Sort, par zone à suite de tests, une ligne `<zone> tout`, `<zone> rien` ou
// `<zone> fichiers <test>...` (chemins relatifs à la zone).
//
// Un test est touché quand un fichier modifié est dans sa fermeture : ce qu'il
// importe, ce qu'il nomme (un `src/main.ts` qu'il lance, un `docs/…` qu'il lit),
// et de proche en proche ce que ses helpers importent ou nomment — sans entrer
// dans le code du produit : ce qu'un module du produit importe à son tour n'est
// pas suivi. Ce qui casse de loin se voit sur la base, où tout se joue. Un fichier
// modifié qui n'est ni du code ni un test (une page de doc, un script, un
// manifest) touche les fichiers qui citent son nom.
// `--proches` (`BRIGADE_GATES_TESTS=proches`, au poste du dev) : seuls les
// tests que le changement modifie, et ceux qui portent le nom d'un fichier
// modifié (`src/rail.ts` → `test/rail.test.ts`) — quelques secondes. Les gates
// d'une station jouent la fermeture entière, comme la CI sur la PR (#2565) ; la
// base joue tout.
// Tout jouer quand le doute est permis : aucun fichier modifié (la base
// elle-même), un fichier qui règle toute une suite (package.json, tsconfig, le
// setup), ou une erreur ici — les gates jouent alors la suite entière.
// Sous `--proches`, un package.json de zone dont rien n'a bougé hors de ses
// scripts, ceux de la suite compris, ne rejoue pas les deux suites (#2102) :
// pour un script `test` changé, elles tenaient la box deux minutes et demie et
// 880 s de processeur. Sa zone joue ses tests proches à travers le nouveau
// script, et son contrôle de types ; sans test proche, elle se joue entière —
// le nouveau script tourne au moins une fois sur la station. L'autre zone ne
// lance pas ce script : elle joue ses proches. Une dépendance, un lockfile, un
// tsconfig ou le setup changés, eux, rejouent toujours tout.
// Aucun fichier modifié au-delà de la souche, en revanche, n'est pas la base :
// c'est un changement au diff vide — un commit vide, que la pass juge fusionné
// avec la base, au même arbre qu'elle. Il ne touche rien, et n'y joue pas la
// suite entière, qui tourne sur la base (#1889).
// Un package.json de zone dont seuls les scripts ont changé, hors `test` qui
// règle la suite, ne règle rien d'entier — une commande ajoutée ne rejoue pas
// les deux suites (#1611) : il touche les tests qui lisent un package.json.
// Un fichier ajouté, renommé ou retiré touche le test qui en liste le dossier (#4921) :
// celui qui cite un dossier ancêtre du fichier (`"docs/superpowers"`), comme
// `runtime/test/docs.test.ts` ; une simple modification d'une page n'y change rien. « Ajouté »
// se lit à la souche (absent d'elle ; sans souche, le doute le tient pour ajouté), « retiré » sur le disque.
// Un fichier que le téléphone embarque touche le test du paquet qui le pose (#4921) : les modules
// que `poserLesModules` de `app/packaging/android.ts` prend en entrée (les `join(APP, "src", …)` qu'il
// nomme) et, de proche en proche, ce qu'ils importent dans `app/src/` et `runtime/src/`, la vue d'`app/src/vue/`
// et ce que le paquet importe lui-même — rien à tenir à la main : ce que le paquet nomme fait la liste.
// Ce qu'il était se lit à la souche : `--souche <commit>`, sinon celle des
// gates — l'ancêtre commun avec la branche d'intégration.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { posix } from "node:path";

// Des chemins en `/` partout, sous Windows aussi : ceux que git donne, et ceux
// que les règles lisent (`runtime/test/…`). Ceux de `node:path` y prendraient
// des `\`, et aucun test ne serait plus sous `test/` (#1611).
const { basename, dirname, join, normalize, relative } = posix;

const ZONES = ["runtime", "app"];
const CODE = /\.(ts|mts|js|mjs|cjs)$/;
const IGNORES = new Set(["node_modules", ".git", ".brigade-state", "construit", "dist"]);
// Ce qui règle une suite entière : un changement ici rejoue tout.
const GLOBAUX = [/^(runtime|app)\/package(-lock)?\.json$/, /^(runtime|app)\/tsconfig[^/]*\.json$/, /^\.claude\/brigade\/worktree-setup\.sh$/, /^package(-lock)?\.json$/];

const modifies = readFileSync(0, "utf8").split("\n").map((l) => l.trim()).filter(Boolean);
const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
// La souche que lisent les gates : la base est `BRIGADE_GATES_BASE`, le binding
// « Branche d'intégration » du CLAUDE.md, ou `main` ; `origin/` d'abord.
function soucheDesGates() {
  let base = process.env.BRIGADE_GATES_BASE;
  try {
    base ||= /^- \*\*Branche d'intégration\*\* : `([^`]*)`/m.exec(readFileSync("CLAUDE.md", "utf8"))?.[1];
  } catch {}
  for (const ref of [`origin/${base || "main"}`, base || "main"]) {
    try {
      return git("merge-base", ref, "HEAD").trim();
    } catch {}
  }
  return undefined;
}
const souche = process.argv.includes("--souche")
  ? process.argv[process.argv.indexOf("--souche") + 1]
  : modifies.some((f) => /^(runtime|app)\/package\.json$/.test(f))
    ? soucheDesGates()
    : undefined;
// Les scripts qui règlent la suite elle-même : changés, ils la rejouent entière.
const SCRIPTS_DE_SUITE = new Set(["test", "pretest", "posttest"]);
// Un package.json de zone dont rien n'a bougé hors de ses scripts, ni ceux de la
// suite — sauf `suiteComprise`. Le doute — pas de souche, une version illisible,
// ajouté ou supprimé — le laisse régler tout.
function seulsSesScripts(chemin, suiteComprise = false) {
  if (!souche || !/^(runtime|app)\/package\.json$/.test(chemin)) return false;
  try {
    const avant = JSON.parse(git("show", `${souche}:${chemin}`));
    const apres = JSON.parse(readFileSync(chemin, "utf8"));
    const { scripts: sa = {}, ...ra } = avant;
    const { scripts: sp = {}, ...rp } = apres;
    if (JSON.stringify(ra) !== JSON.stringify(rp) || typeof sa !== "object" || typeof sp !== "object" || !sa || !sp) return false;
    return [...new Set([...Object.keys(sa), ...Object.keys(sp)])].every((nom) => sa[nom] === sp[nom] || suiteComprise || !SCRIPTS_DE_SUITE.has(nom));
  } catch {
    return false;
  }
}
// La tête au-delà de la souche — `--souche`, sinon celle des gates —, qui en
// descend sans l'être. Le doute — pas de dépôt, pas de souche, une souche
// inconnue ou qui n'est pas son ancêtre — la tient pour la base.
function auDelaDeLaSouche() {
  const de = souche ?? soucheDesGates();
  if (!de) return false;
  try {
    const tete = git("rev-parse", "HEAD").trim();
    const depart = git("rev-parse", "--verify", `${de}^{commit}`).trim();
    git("merge-base", "--is-ancestor", depart, tete);
    return depart !== tete;
  } catch {
    return false;
  }
}
// Le code des deux zones : un test de l'une lit souvent l'autre.
const fichiers = ZONES.flatMap((zone) => lister(zone));
const connus = new Set(fichiers);
const parNom = new Map();
for (const f of fichiers) {
  const n = basename(f);
  parNom.set(n, [...(parNom.get(n) ?? []), f]);
}
const textes = new Map(fichiers.map((f) => [f, readFileSync(f, "utf8")]));

// Les tests qui comptent du code par dossier (#4952) : un test de taille lit `app/src` en le parcourant, sans rien
// importer, et le code du produit est une feuille de la fermeture — #4911 portait `app/src` à 30 323 lignes pour une
// limite de 30 000 sans que le test soit touché. Il l'écrit en tête : `// gates: compte <chemin> ...`, des préfixes ;
// un fichier modifié, ajouté ou retiré sous l'un d'eux le touche. `--compte` ne sort que ceux-là, un par ligne
// (`<zone>/test/…`) : la CI les joue sur toute PR, sur le résultat de sa fusion dans sa base. Lu avant les sorties
// `tout`/`rien` : un fichier global changé avec eux ne les dispense pas de jouer.
const COMPTE = /^\/\/ gates: compte (.+)$/m;
const compte = (t) => COMPTE.exec(textes.get(t).slice(0, 4000))?.[1].trim().split(/\s+/) ?? [];
const compteModifie = (t) => compte(t).some((p) => modifies.some((m) => normalize(m).startsWith(p)));
if (process.argv.includes("--compte")) {
  for (const t of fichiers) if (t.endsWith(".test.ts") && compteModifie(t)) console.log(t);
  process.exit(0);
}

if (modifies.length === 0 && auDelaDeLaSouche()) {
  for (const zone of ZONES) console.log(`${zone} rien`);
  process.exit(0);
}
const PROCHES = process.argv.includes("--proches");
const scriptsSeuls = new Set(modifies.filter((f) => seulsSesScripts(f)));
// Sous `--proches` : les package.json dont seuls les scripts ont changé, ceux de la suite compris.
const suiteSeule = new Set(PROCHES ? modifies.filter((f) => !scriptsSeuls.has(f) && seulsSesScripts(f, true)) : []);
if (modifies.length === 0 || modifies.some((f) => !scriptsSeuls.has(f) && !suiteSeule.has(f) && GLOBAUX.some((g) => g.test(f)))) {
  for (const zone of ZONES) console.log(`${zone} tout`);
  process.exit(0);
}
// Les tests lents de bout en bout — une vraie station, de vraies attentes —
// portent `// gates: base` dans leur en-tête : ils tournent sur la base, où tout
// se joue, et ne sont proches que d'un changement qui les modifie lui-même —
// jamais d'un fichier qui porte leur nom, ni touchés par ce qu'ils importent.
const DE_LA_BASE = /^\/\/ gates: base$/m;
const deLaBase = (t, texte = readFileSync(t, "utf8")) => DE_LA_BASE.test(texte.slice(0, 4000));
if (PROCHES) {
  for (const zone of ZONES) {
    const noms = new Set(modifies.filter((m) => m.startsWith(`${zone}/`) && CODE.test(m)).map((m) => basename(m).replace(/(\.test)?\.[^.]+$/, "")));
    // Un test modifié est proche où qu'il soit dans la zone : un script de suite
    // changé en joue souvent un dossier neuf, hors de `test/` (#2102).
    const proches = lister(zone).filter((t) => t.endsWith(".test.ts") && (modifies.includes(t) || (t.startsWith(`${zone}/test/`) && noms.has(basename(t, ".test.ts")) && !deLaBase(t))));
    if (proches.length === 0 && suiteSeule.has(`${zone}/package.json`)) console.log(`${zone} tout`);
    else console.log(proches.length === 0 ? `${zone} rien` : `${zone} fichiers ${proches.map((t) => relative(zone, t)).join(" ")}`);
  }
  process.exit(0);
}

function lister(dossier, vus = []) {
  let noms;
  try {
    noms = readdirSync(dossier);
  } catch {
    return vus;
  }
  for (const nom of noms) {
    if (IGNORES.has(nom)) continue;
    const chemin = join(dossier, nom);
    const st = statSync(chemin, { throwIfNoEntry: false });
    if (st?.isDirectory()) lister(chemin, vus);
    else if (st?.isFile() && CODE.test(nom)) vus.push(normalize(chemin));
  }
  return vus;
}

// Les arêtes d'un fichier : ses imports relatifs résolus, et, pour un test, tout
// nom de fichier de code qu'il cite (un chemin qu'il lance ou lit) — par son nom,
// donc au large.
const CITE = /[\w.@-]+\.(?:ts|mts|js|mjs|cjs)\b/g;
const IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["'`](\.{1,2}\/[^"'`]+)["'`]/g;
// Un import de type ne fait rien tourner : le typecheck le couvre. Un helper ne
// le suit pas ; un test, si : sans lui, un fichier que ses tests n'importent que
// pour ses types (`src/evenements.ts`), seul changé, ne jouerait rien — ni
// tests, ni typecheck (#1611).
const IMPORT_DE_TYPE = /^\s*import\s+type\b[^;]*;/gm;
const sousTest = (f) => /^(runtime|app)\/test\//.test(f);
const aretes = new Map();
for (const [f, texte] of textes) {
  const vers = new Set();
  for (const [, cible] of (f.endsWith(".test.ts") ? texte : texte.replace(IMPORT_DE_TYPE, "")).matchAll(IMPORT)) {
    const resolu = normalize(join(dirname(f), cible));
    // Un helper partagé (`aides/cuisine.ts`) importe presque tout le produit, et
    // ferait toucher chaque test qui l'utilise par presque tout : de lui, seuls
    // les autres helpers se suivent. Ce qu'un test exerce à travers lui se
    // rattrape sur la base.
    if (connus.has(resolu) && (f.endsWith(".test.ts") || !sousTest(f) || sousTest(resolu))) vers.add(resolu);
  }
  // Un nom cité ne compte que dans un test : un helper partagé en cite beaucoup
  // (le `main.ts` qu'il sait lancer), et ferait toucher chaque test par tout.
  // Le chemin d'un import est déjà une arête, résolue : son nom seul, cité, ferait
  // toucher chaque fichier du même nom — `../src/kitchen.ts` de l'app tirait
  // `runtime/test/aides/cuisine.ts`, qui sert presque tout le runtime (#1611).
  if (f.endsWith(".test.ts")) for (const [nom] of texte.replace(IMPORT, "").matchAll(CITE)) for (const g of parNom.get(basename(nom)) ?? []) if (g !== f) vers.add(g);
  aretes.set(f, vers);
}

// Ce que le téléphone embarque (#4921) : pour chaque paquet qui pose des modules
// (`export function poserLesModules`), ses entrées — les `join(APP, "src", …)` qu'il nomme et ce qu'il
// importe — suivies à travers `app/src/` et `runtime/src/` comme `poserLesModules` les suit (sans les
// imports de type), plus la vue qu'il pose. Un test qui importe ce paquet est touché par chacun.
const EMBARQUES = new Map();
for (const [paquet, texte] of textes) {
  if (sousTest(paquet) || !/export function poserLesModules\b/.test(texte)) continue;
  const app = paquet.split("/")[0];
  const pile = [...texte.matchAll(/join\(APP,\s*((?:"[^"]+",?\s*)+)\)/g)].map((m) => normalize(join(app, ...[...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1])))).filter((f) => connus.has(f));
  for (const [, cible] of texte.replace(IMPORT_DE_TYPE, "").matchAll(IMPORT)) pile.push(normalize(join(dirname(paquet), cible)));
  const vus = new Set();
  while (pile.length > 0) {
    const f = pile.pop();
    if (vus.has(f) || !connus.has(f) || sousTest(f)) continue;
    vus.add(f);
    for (const [, cible] of textes.get(f).replace(IMPORT_DE_TYPE, "").matchAll(IMPORT)) pile.push(normalize(join(dirname(f), cible)));
  }
  for (const f of fichiers) if (f.startsWith(`${app}/src/vue/`)) vus.add(f);
  EMBARQUES.set(paquet, vus);
}
for (const [f, vers] of aretes) for (const g of [...vers]) for (const e of EMBARQUES.get(g) ?? []) if (e !== f) vers.add(e);

// La fermeture d'un test, mémorisée par fichier.
const fermetures = new Map();
function fermeture(depart) {
  const vu = new Set([depart]);
  const pile = [depart];
  while (pile.length > 0) {
    for (const g of aretes.get(pile.pop()) ?? []) {
      if (!vu.has(g)) {
        vu.add(g);
        // Seuls les fichiers sous test/ se suivent : le code du produit est une
        // feuille. Un test est touché par ce que lui ou ses helpers utilisent
        // directement ; ce qui n'en dépend que de loin se rattrape sur la base.
        if (/^(runtime|app)\/test\//.test(g)) pile.push(g);
      }
    }
  }
  return vu;
}

// Ce que cite un fichier modifié qui n'est pas du code : son chemin, ou son nom.
const autres = modifies.filter((m) => !connus.has(normalize(m)) && !scriptsSeuls.has(m));
// Seul ce qui est sous test/ compte : le code cite des pages de doc et des scripts
// dans ses commentaires, sans les lire.
// Le dossier cité seul, fin de chaîne comprise : `docs/runtime.md` ne cite pas `docs/runtime`.
const citeLeDossier = (t, dossier) => new RegExp(`${dossier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/?["'\`]`).test(t);
// Ajouté (absent de la souche) ou retiré (absent du disque) : le doute, sans souche, le tient pour ajouté.
const deLaSouche = souche ?? soucheDesGates();
// Mémorisé par chemin : chaque test et chaque fichier de sa fermeture le redemandent, et une PR de captures
// compte des centaines de fichiers non code — un `git cat-file` chacun à chaque fois dépassait le délai du plan.
const neufsOuRetires = new Map();
const neufOuRetire = (m) => {
  if (!neufsOuRetires.has(m)) neufsOuRetires.set(m, calculeNeufOuRetire(m));
  return neufsOuRetires.get(m);
};
const calculeNeufOuRetire = (m) => {
  if (!existsSync(m)) return true;
  if (!deLaSouche) return true;
  try {
    git("cat-file", "-e", `${deLaSouche}:${m}`);
    return false;
  } catch {
    return true;
  }
};
const ancetres = (m) => {
  const dossiers = [];
  for (let d = dirname(m); d.includes("/") && !d.startsWith(".claude/"); d = dirname(d)) dossiers.push(d);
  return dossiers;
};
const listeLesDossiers = (t, m) => neufOuRetire(m) && ancetres(m).some((d) => citeLeDossier(t, d));
const citesMemo = new Map();
const cites = (f) => {
  if (!citesMemo.has(f)) citesMemo.set(f, calculeCites(f));
  return citesMemo.get(f);
};
const calculeCites = (f) => sousTest(f) && autres.some((m) => {
    const t = textes.get(f);
    // Un helper qui lit tout un dossier (`docs/runtime`) le cite sans nommer ses pages.
    // `.claude/brigade` n'en est pas un : les tests le créent dans leurs faux
    // worktrees, et nomment le script du dépôt qu'ils jouent (#1611).
    const dossier = dirname(m);
    return listeLesDossiers(t, m) || t.includes(m) || t.includes(basename(m)) || (dossier.includes("/") && !dossier.startsWith(".claude/") && citeLeDossier(t, dossier));
  });
const codeModifie = new Set(modifies.map(normalize).filter((m) => connus.has(m)));
// Des scripts changés touchent ce qui peut les lire : tout fichier qui nomme
// `package.json` hors de ses commentaires, au large — le chemin dans une
// constante, lu plus loin, ou par un autre moyen que `readFileSync`. Le code
// du produit compte aussi : un test qui lance un fichier de `runtime/src` dépend des
// scripts qu'il lit, sans les lire lui-même (#1611). Un commentaire, lui, ne lit
// rien : seules en tombent les lignes qui commencent par `//`, `/*` ou `*`.
const COMMENTAIRE = /^\s*(?:\/\/|\/\*|\*).*$/gm;
const lecteurs = new Map();
const litDesScripts = (f) => {
  if (!lecteurs.has(f)) lecteurs.set(f, textes.get(f).replace(COMMENTAIRE, "").includes("package.json"));
  return lecteurs.get(f);
};

for (const zone of ZONES) {
  const tests = fichiers.filter((f) => f.startsWith(`${zone}/test/`) && f.endsWith(".test.ts"));
  if (tests.length === 0) {
    console.log(`${zone} rien`);
    continue;
  }
  // Les tests de la base (`// gates: base`, plus haut) ne sont jamais touchés.
  const touches = tests.filter((t) => !deLaBase(t, textes.get(t))).filter((t) => {
    if (compteModifie(t)) return true;
    let ferme = fermetures.get(t);
    if (!ferme) fermetures.set(t, (ferme = fermeture(t)));
    for (const f of ferme) if (codeModifie.has(f) || (autres.length > 0 && cites(f)) || (scriptsSeuls.size > 0 && litDesScripts(f))) return true;
    return false;
  });
  console.log(touches.length === 0 ? `${zone} rien` : touches.length === tests.length ? `${zone} tout` : `${zone} fichiers ${touches.map((t) => relative(zone, t)).join(" ")}`);
}
