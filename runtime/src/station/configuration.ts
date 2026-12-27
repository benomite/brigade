import { readFileSync } from "node:fs";
import { PROJECT_NAME } from "./project-name.ts";
import { DECISIONS } from "./decision-names.ts";

export const CONFIGURATION = "projets";

export type ConfiguredProject = {
  nom: string;
  depot: string;
  base: string | null;
  reglages: Record<string, string>;
  ligne: string;
};

export type Configuration = { projets: ConfiguredProject[]; problemes: string[] };
const SETTING = /^(BRIGADE_[A-Z0-9_]+)=(.*)$/;

const HELD: Record<string, string> = {
  BRIGADE_PROJECT: "c'est le premier champ de la ligne",
  BRIGADE_GITHUB_REPO: "c'est le deuxième champ de la ligne",
  BRIGADE_BASE_BRANCH: "c'est le troisième champ de la ligne, ou le dépôt du projet qui la déclare",
  BRIGADE_STATE_DIR: `la station range l'état de chaque projet sous \`etat/\``,
  BRIGADE_WORKTREES_DIR: "la station range les worktrees de chaque projet dans son atelier",
  BRIGADE_STATION_DIR: "c'est le répertoire de la station, pas d'un projet",
};

const BECAME_DECISIONS: readonly string[] = ["BRIGADE_CEILING_MODEL", "BRIGADE_CEILING_EFFORT"];

export function readConfiguration(text: string): Configuration {
  const projects: ConfiguredProject[] = [];
  const problems: string[] = [];
  text.split("\n").forEach((raw, rank) => {
    const fields = raw.trim().split(/\s+/).filter(Boolean);
    if (fields.length === 0 || fields[0]?.startsWith("#")) return;
    const refuse = (why: string) => void problems.push(`ligne ${rank + 1} de la configuration (« ${raw.trim().slice(0, 80)} ») : ${why}`);
    const [name = "", repository, ...remains] = fields;
    if (repository === undefined) return refuse("attendu le nom du projet, son dépôt GitHub (<owner>/<repo>), et sa branche d'intégration si son dépôt ne la déclare pas");
    const base = remains[0] !== undefined && !SETTING.test(remains[0]) ? remains[0] : null;
    const suite = base === null ? remains : remains.slice(1);
    if (!PROJECT_NAME.test(name)) return refuse(`nom de projet invalide — attendu un identifiant court en minuscules, chiffres et tirets (brigade, compta)`);
    if (projects.some((project) => project.nom === name && project.ligne === fields.join(" "))) return;
    if (projects.some((project) => project.nom === name)) return refuse(`le projet « ${name} » a déjà sa ligne`);
    const settings: Record<string, string> = {};
    for (const field of suite) {
      const [, key, value] = SETTING.exec(field) ?? [];
      if (key === undefined || value === undefined) return refuse(`« ${field.slice(0, 40)} » n'est pas un réglage — attendu BRIGADE_…=valeur`);
      if (key in HELD) return refuse(`${key} ne se règle pas sur la ligne : ${HELD[key]}`);
      if ((DECISIONS as readonly string[]).includes(key) && !BECAME_DECISIONS.includes(key)) return refuse(`${key} est une décision du chef : elle vit au journal du projet, pas dans la configuration`);
      if (key in settings) return refuse(`${key} est réglé deux fois`);
      settings[key] = value;
    }
    projects.push({ nom: name, depot: repository, base, reglages: settings, ligne: fields.join(" ") });
  });
  return { projets: projects, problemes: problems };
}

export function readConfigurationFile(file: string): Configuration {
  try {
    return readConfiguration(readFileSync(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { projets: [], problemes: [] };
    return { projets: [], problemes: [`configuration illisible (${file}) — ${error instanceof Error ? error.message : String(error)}`] };
  }
}
