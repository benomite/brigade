// La règle des 2 s (#2129) : aucun test ne dure plus de 2 s, aucune garde (`jusqua` ou toute attente bornée)
// ne dépasse 2 s. Ce module juge ; `reporteur.ts` lui donne les durées mesurées, `garde-duree.test.ts` les
// gardes écrites. Les fautes d'aujourd'hui sont dans `exceptions.ts`, et une exception inutile est elle-même
// une faute : la liste ne peut pas rancir.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const LIMITE_MS = 2000;
export type Exception = { file: string; test: string } | { file: string; garde: string };
export type Garde = { file: string; garde: string; ms: number; line: number };

// Le chemin d'un fichier depuis la racine du runtime, toujours en `/` (sous Windows le système écrit `\`).
export const chemin = (racine: string, fichier: string): string => relative(racine, fichier).split(sep).join("/");

const RACINE_RUNTIME = fileURLToPath(new URL("../..", import.meta.url));
// Le dossier de la règle, sans séparateur final : sous Windows il s'écrit en `\`.
const ICI = import.meta.dirname;

// `10_000`, `60 * 1000`, `2 * 60_000` : un produit de littéraux, rien d'autre.
export function valeur(texte: string): number | null {
  const facteurs = texte.trim().split("*").map((f) => f.trim());
  if (!facteurs.every((f) => /^\d[\d_]*(\.\d+)?$/.test(f))) return null;
  return facteurs.reduce((produit, f) => produit * Number(f.replaceAll("_", "")), 1);
}

export function fichiersDeTest(racine = RACINE_RUNTIME): string[] {
  const trouves: string[] = [];
  const parcourir = (dossier: string): void => {
    for (const e of readdirSync(dossier, { withFileTypes: true })) {
      const chemin = join(dossier, e.name);
      if (e.isDirectory()) {
        if (chemin !== ICI && !chemin.startsWith(ICI + sep)) parcourir(chemin);
      } else if (e.name.endsWith(".ts")) trouves.push(chemin);
    }
  };
  parcourir(join(racine, "test"));
  return trouves.sort();
}

// Le texte sans ses commentaires de ligne, longueurs conservées (les numéros de ligne restent justes).
function sansCommentaires(texte: string): string {
  return texte.replace(/(^|[^:"'`\\])\/\/[^\n]*/g, (m, avant) => avant + " ".repeat(m.length - avant.length));
}

const NOM_DE_GARDE = /\b([A-Za-z_]*(?:timeout|delai|plafond|garde)[A-Za-z_]*)\s*[:=]\s*([^;\n,{}]*\d[^;\n,{}]*)/gi;

// Le plus grand littéral d'une valeur (`60_000`, `cond ? 180_000 : 100_000`), avec son écriture.
function valeurMax(texte: string): { ms: number; ecrit: string } | null {
  const nombres = [...texte.matchAll(/(?<![\w.])\d[\d_]*(?![\w.])/g)].map((n) => ({ ms: valeur(n[0]) ?? 0, ecrit: n[0] }));
  return nombres.length > 0 ? nombres.reduce((a, b) => (b.ms > a.ms ? b : a)) : null;
}

function ligneDe(texte: string, index: number): number {
  return texte.slice(0, index).split("\n").length;
}

// Les arguments de premier niveau d'un appel dont `ouvrante` est l'index de la parenthèse.
function arguments_(texte: string, ouvrante: number): string[] {
  const args: string[] = [];
  let profondeur = 0;
  let debut = ouvrante + 1;
  let guillemet: string | null = null;
  for (let i = ouvrante; i < texte.length; i++) {
    const c = texte[i]!;
    if (guillemet) {
      if (c === "\\") i++;
      else if (c === guillemet) guillemet = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") guillemet = c;
    else if ("([{".includes(c)) profondeur++;
    else if (")]}".includes(c)) {
      profondeur--;
      if (profondeur === 0) {
        args.push(texte.slice(debut, i));
        return args;
      }
    } else if (c === "," && profondeur === 1) {
      args.push(texte.slice(debut, i));
      debut = i + 1;
    }
  }
  return args;
}

// Les gardes de plus de 2 s écrites dans un fichier : le délai de `jusqua(condition, délai)` et toute
// affectation d'un littéral à un nom de timeout, délai, plafond ou garde. Un délai qui n'est pas un littéral
// (la valeur par défaut de `jusqua`, une constante) n'est vu qu'à sa définition.
export function gardesDuFichier(texte: string, file: string): Garde[] {
  const code = sansCommentaires(texte);
  const trouvees = new Map<string, Garde>();
  const noter = (garde: string, ms: number, index: number): void => {
    if (ms > LIMITE_MS && !trouvees.has(garde)) trouvees.set(garde, { file, garde, ms, line: ligneDe(code, index) });
  };
  for (const m of code.matchAll(/\bjusqua\s*\(/g)) {
    const args = arguments_(code, m.index + m[0].length - 1);
    const delai = args[1];
    const ms = delai === undefined ? null : valeur(delai);
    if (delai !== undefined && ms !== null) noter(`jusqua(…, ${delai.trim()})`, ms, m.index);
  }
  for (const m of code.matchAll(NOM_DE_GARDE)) {
    const max = valeurMax(m[2] ?? "");
    if (max !== null) noter(`${m[1]}: ${max.ecrit}`, max.ms, m.index);
  }
  return [...trouvees.values()];
}

export function gardesDuDepot(racine = RACINE_RUNTIME): Garde[] {
  return fichiersDeTest(racine).flatMap((f) => gardesDuFichier(readFileSync(f, "utf8"), chemin(racine, f)));
}

const nomme = (e: Exception): string => ("test" in e ? `test « ${e.test} »` : `garde ${e.garde}`);

// Les gardes trouvées, moins celles que la liste excuse ; puis les excuses dont la garde n'existe plus.
export function jugerLesGardes(gardes: Garde[], exceptions: Exception[], fichiersLus: Set<string>): string[] {
  const excusees = new Set(exceptions.filter((e): e is { file: string; garde: string } => "garde" in e).map((e) => `${e.file}\0${e.garde}`));
  const vues = new Set(gardes.map((g) => `${g.file}\0${g.garde}`));
  const fautes = gardes
    .filter((g) => !excusees.has(`${g.file}\0${g.garde}`))
    .map((g) => `${g.file}:${g.line} : garde ${g.garde} = ${g.ms} ms, la limite est ${LIMITE_MS} ms`);
  for (const e of exceptions) {
    if (!("garde" in e)) continue;
    if (!fichiersLus.has(e.file)) fautes.push(`exception périmée : ${nomme(e)} dans ${e.file} — le fichier n'existe plus`);
    else if (!vues.has(`${e.file}\0${e.garde}`)) fautes.push(`exception périmée : ${nomme(e)} dans ${e.file} — plus de garde de ce genre au-delà de ${LIMITE_MS} ms ; retire-la de exceptions.ts`);
  }
  return fautes;
}

// Un test mesuré. Le garde de blocage crée les tests à la place des fichiers : le lanceur ne dit donc pas de
// quel fichier est un test. `fichiers` est celui, ou ceux, où son titre est écrit (`fichiersDuTitre`).
export type Mesure = { fichiers: string[]; test: string; ms: number };

const ecritures = (titre: string): string[] => [titre, titre.replaceAll("\\", "\\\\").replaceAll("'", "\\'"), titre.replaceAll('"', '\\"'), titre.replaceAll("`", "\\`")];

// Les fichiers de test où ce titre est écrit. Un titre bâti (`${…}`) n'y est pas en entier : on cherche alors
// son plus long bout continu, en tête ou en queue — à longueur égale, la queue —, d'au moins 20 caractères.
// Rien trouvé : liste vide. Le reporter cherche des centaines de titres dans des centaines de sources (#2464) :
// les sources sont lues d'un bloc, chaque titre n'y est cherché qu'une fois, et le plus long bout se trouve
// par dichotomie — un bout écrit quelque part l'est aussi raccourci —, pas en essayant chaque coupe.
type Index = { tout: string; debuts: number[]; noms: string[]; cherches: Map<string, string[]> };
const INDEX = new WeakMap<Map<string, string>, Index>();
export function fichiersDuTitre(titre: string, sources: Map<string, string>): string[] {
  let index = INDEX.get(sources);
  if (index === undefined) {
    // Un titre ne porte pas de \0 : aucun ne se lit à cheval sur deux sources.
    const noms = [...sources.keys()];
    const debuts: number[] = [];
    let longueur = 0;
    for (const texte of sources.values()) {
      debuts.push(longueur);
      longueur += texte.length + 1;
    }
    index = { tout: [...sources.values()].join("\0"), debuts, noms, cherches: new Map() };
    INDEX.set(sources, index);
  }
  const trouves = index.cherches.get(titre) ?? chercherLeTitre(titre, index);
  index.cherches.set(titre, trouves);
  return [...trouves];
}

function chercherLeTitre(titre: string, { tout, debuts, noms }: Index): string[] {
  // Le rang de la source qui porte le caractère `position` du bloc.
  const sourceDe = (position: number): number => {
    let [bas, haut] = [0, debuts.length - 1];
    while (bas < haut) {
      const milieu = (bas + haut + 1) >> 1;
      if (debuts[milieu]! <= position) bas = milieu;
      else haut = milieu - 1;
    }
    return bas;
  };
  const contenant = (bout: string): string[] => {
    const rangs = new Set<number>();
    for (const forme of new Set(ecritures(bout))) {
      for (let position = tout.indexOf(forme); position !== -1; ) {
        const rang = sourceDe(position);
        rangs.add(rang);
        position = rang + 1 < debuts.length ? tout.indexOf(forme, debuts[rang + 1]) : -1;
      }
    }
    return [...rangs].sort((a, b) => a - b).map((rang) => noms[rang]!);
  };
  const entier = contenant(titre);
  if (entier.length > 0) return entier;
  // La plus longue tête, ou queue, écrite quelque part : entre 20 caractères et le titre moins un, 19 si aucune.
  const plusLong = (bout: (longueur: number) => string): number => {
    let [ecrite, absente] = [19, titre.length];
    while (absente - ecrite > 1) {
      const milieu = (ecrite + absente) >> 1;
      if (contenant(bout(milieu)).length > 0) ecrite = milieu;
      else absente = milieu;
    }
    return ecrite;
  };
  const queue = plusLong((longueur) => titre.slice(titre.length - longueur));
  const tete = plusLong((longueur) => titre.slice(0, longueur));
  if (Math.max(queue, tete) < 20) return [];
  return queue >= tete ? contenant(titre.slice(titre.length - queue)) : contenant(titre.slice(0, tete));
}

export function sourcesDesTests(racine = RACINE_RUNTIME): Map<string, string> {
  const sources = new Map<string, string>();
  for (const f of [...fichiersDeTest(racine), ...fichiersDeTestsDuRepertoire(join(racine, "test-hang-guard"))]) sources.set(chemin(racine, f), readFileSync(f, "utf8"));
  return sources;
}

function fichiersDeTestsDuRepertoire(dossier: string): string[] {
  return readdirSync(dossier, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".test.ts")).map((f) => join(dossier, f));
}

const sert = (m: Mesure, e: { file: string }): boolean => m.fichiers.includes(e.file);

// Les durées mesurées, moins les tests que la liste excuse ; puis les excuses d'un fichier qui a tourné et
// dont le test n'a pas paru. Un test redevenu rapide reste excusé : sa durée suit la charge de la machine, et
// une exception ne doit pas clignoter selon qu'elle est quiète ou chargée. Un fichier qui n'a pas tourné (suite partielle) ne juge rien.
// `ecrit(fichier, titre)` dit si ce titre est encore écrit dans ce fichier : un test sauté sur cette machine
// (Windows, pas de pwsh) ne paraît pas, sans avoir disparu du code.
// `jugee(mesure)` dit si ce test est de ceux qu'on juge (sur une PR : ceux qu'elle ajoute ou change) ; par défaut, tous.
export function jugerLesDurees(mesures: Mesure[], exceptions: Exception[], fichiersJoues: Set<string>, ecrit: (fichier: string, titre: string) => boolean = () => false, jugee: (m: Mesure) => boolean = () => true): string[] {
  const excuses = exceptions.filter((e): e is { file: string; test: string } => "test" in e);
  const fautes = mesures
    .filter((m) => m.ms > LIMITE_MS && !excuses.some((e) => e.test === m.test && sert(m, e)) && jugee(m))
    .map((m) => `${m.fichiers.join(" ou ") || "fichier inconnu"} : le test « ${m.test} » dure ${Math.round(m.ms)} ms, la limite est ${LIMITE_MS} ms`);
  for (const e of excuses) {
    if (!fichiersJoues.has(e.file)) continue;
    const vus = mesures.filter((m) => m.test === e.test && sert(m, e));
    if (vus.length === 0 && !ecrit(e.file, e.test)) fautes.push(`exception périmée : ${nomme(e)} dans ${e.file} — ce test n'existe plus ; retire-le de exceptions.ts`);
  }
  return fautes;
}

// Les trois façons de juger (#2322). `strict` : toute faute échoue (les gates, la station). `pr` : seuls échouent
// les tests que la PR ajoute ou change ; les autres tests lents sont rapportés. `main` : tout est rapporté, rien
// n'échoue, car la durée d'un test suit la charge du runner et ne doit pas rougir `main` après le merge.
export type Mode = { genre: "strict" } | { genre: "pr"; touche: (m: Mesure) => boolean } | { genre: "main" };

export function verdict(mesures: Mesure[], exceptions: Exception[], fichiersJoues: Set<string>, ecrit: (fichier: string, titre: string) => boolean, mode: Mode): { echecs: string[]; rapport: string[] } {
  const toutes = jugerLesDurees(mesures, exceptions, fichiersJoues, ecrit);
  if (mode.genre === "main") return { echecs: [], rapport: toutes };
  if (mode.genre === "strict") return { echecs: toutes, rapport: [] };
  const echecs = jugerLesDurees(mesures, exceptions, fichiersJoues, ecrit, mode.touche);
  return { echecs, rapport: toutes.filter((f) => !echecs.includes(f)) };
}

// Les lignes ajoutées ou changées par fichier, lues dans un `git diff -U0` (les `+++ b/<fichier>` et les `@@ -a,b +c,d @@`).
export function lignesChangees(diff: string): Map<string, Set<number>> {
  const parFichier = new Map<string, Set<number>>();
  let courant: Set<number> | null = null;
  for (const ligne of diff.split("\n")) {
    const f = /^\+\+\+ b\/(.+)$/.exec(ligne);
    if (f) {
      courant = new Set();
      parFichier.set(f[1]!, courant);
      continue;
    }
    if (ligne.startsWith("+++ ")) courant = null; // /dev/null : fichier supprimé
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(ligne);
    if (h && courant) {
      const debut = Number(h[1]);
      const n = h[2] === undefined ? 1 : Number(h[2]);
      for (let i = 0; i < n; i++) courant.add(debut + i);
      if (n === 0) courant.add(debut); // suppression pure : la ligne qui la suit est touchée
    }
  }
  return parFichier;
}

// Les lignes de HEAD changées dans les deux diffs : les deux se lisent en numéros de HEAD (#5188).
export function lignesCommunes(a: Map<string, Set<number>>, b: Map<string, Set<number>>): Map<string, Set<number>> {
  const communes = new Map<string, Set<number>>();
  for (const [fichier, lignes] of a) {
    const autres = b.get(fichier);
    if (autres) communes.set(fichier, new Set([...lignes].filter((l) => autres.has(l))));
  }
  return communes;
}

const DECLARATION = /^\s*(?:test|it|describe)(?:\.\w+)?\s*\(/;

// Ce test est-il touché par ces lignes ? Il s'étend de la ligne où son titre est écrit à la veille de la
// déclaration suivante. Titre introuvable dans ce fichier (titre bâti) : le fichier entier compte.
export function testTouche(titre: string, source: string, lignes: Set<number>): boolean {
  if (lignes.size === 0) return false;
  const texte = source.split("\n");
  const formes = ecritures(titre);
  const ou = texte.map((l, i) => (formes.some((e) => l.includes(e)) ? i + 1 : 0)).filter((i) => i > 0);
  if (ou.length === 0) return true;
  return ou.some((debut) => {
    let fin = texte.length;
    for (let i = debut; i < texte.length; i++) if (DECLARATION.test(texte[i]!)) { fin = i; break; }
    return [...lignes].some((l) => l >= debut && l <= fin);
  });
}

export const racineDuRuntime = RACINE_RUNTIME;
