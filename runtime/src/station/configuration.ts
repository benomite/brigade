import { readFileSync } from "node:fs";
import { PROJECT_NAME } from "./project-name.ts";
import { DECISIONS } from "./decision-names.ts";

export const CONFIGURATION = "projets";

export type ProjetConfigure = {
  nom: string;
  depot: string;
  base: string | null;
  reglages: Record<string, string>;
  ligne: string;
};

export type Configuration = { projets: ProjetConfigure[]; problemes: string[] };
const REGLAGE = /^(BRIGADE_[A-Z0-9_]+)=(.*)$/;

const TENUS: Record<string, string> = {
  BRIGADE_PROJECT: "c'est le premier champ de la ligne",
  BRIGADE_GITHUB_REPO: "c'est le deuxième champ de la ligne",
  BRIGADE_BASE_BRANCH: "c'est le troisième champ de la ligne, ou le dépôt du projet qui la déclare",
  BRIGADE_STATE_DIR: `la station range l'état de chaque projet sous \`etat/\``,
  BRIGADE_WORKTREES_DIR: "la station range les worktrees de chaque projet dans son atelier",
  BRIGADE_STATION_DIR: "c'est le répertoire de la station, pas d'un projet",
};

const DEVENUES_DECISIONS: readonly string[] = ["BRIGADE_CEILING_MODEL", "BRIGADE_CEILING_EFFORT"];

export function lireConfiguration(texte: string): Configuration {
  const projets: ProjetConfigure[] = [];
  const problemes: string[] = [];
  texte.split("\n").forEach((brute, rang) => {
    const champs = brute.trim().split(/\s+/).filter(Boolean);
    if (champs.length === 0 || champs[0]?.startsWith("#")) return;
    const refuser = (pourquoi: string) => void problemes.push(`ligne ${rang + 1} de la configuration (« ${brute.trim().slice(0, 80)} ») : ${pourquoi}`);
    const [nom = "", depot, ...reste] = champs;
    if (depot === undefined) return refuser("attendu le nom du projet, son dépôt GitHub (<owner>/<repo>), et sa branche d'intégration si son dépôt ne la déclare pas");
    const base = reste[0] !== undefined && !REGLAGE.test(reste[0]) ? reste[0] : null;
    const suite = base === null ? reste : reste.slice(1);
    if (!PROJECT_NAME.test(nom)) return refuser(`nom de projet invalide — attendu un identifiant court en minuscules, chiffres et tirets (brigade, compta)`);
    if (projets.some((projet) => projet.nom === nom && projet.ligne === champs.join(" "))) return;
    if (projets.some((projet) => projet.nom === nom)) return refuser(`le projet « ${nom} » a déjà sa ligne`);
    const reglages: Record<string, string> = {};
    for (const champ of suite) {
      const [, cle, valeur] = REGLAGE.exec(champ) ?? [];
      if (cle === undefined || valeur === undefined) return refuser(`« ${champ.slice(0, 40)} » n'est pas un réglage — attendu BRIGADE_…=valeur`);
      if (cle in TENUS) return refuser(`${cle} ne se règle pas sur la ligne : ${TENUS[cle]}`);
      if ((DECISIONS as readonly string[]).includes(cle) && !DEVENUES_DECISIONS.includes(cle)) return refuser(`${cle} est une décision du chef : elle vit au journal du projet, pas dans la configuration`);
      if (cle in reglages) return refuser(`${cle} est réglé deux fois`);
      reglages[cle] = valeur;
    }
    projets.push({ nom, depot, base, reglages, ligne: champs.join(" ") });
  });
  return { projets, problemes };
}

export function lireFichierDeConfiguration(fichier: string): Configuration {
  try {
    return lireConfiguration(readFileSync(fichier, "utf8"));
  } catch (erreur) {
    if ((erreur as NodeJS.ErrnoException).code === "ENOENT") return { projets: [], problemes: [] };
    return { projets: [], problemes: [`configuration illisible (${fichier}) — ${erreur instanceof Error ? erreur.message : String(erreur)}`] };
  }
}
