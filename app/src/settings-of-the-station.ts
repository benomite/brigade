// Les dossiers et la porte réseau de la station de cet ordinateur, tels que le chef les change sur sa page :
// un fichier de cette machine, à côté du fichier de l'app, jamais dans un dépôt. Il ne garde que ce que le
// chef a changé — un dossier, les hôtes qu'il ouvre en plus du socle et de ce que le dépôt déclare ; le reste se lit
// là où la station le calcule. Le fichier est relu à chaque lecture : ce qui est écrit se montre au rechargement.
// Le moteur de ses cooks : seuls ceux qui tournent vraiment se choisissent — aujourd'hui l'abonnement Claude, `engine` aux
// valeurs de `ENGINES`. Ce que les cooks ignorent n'est plus un choix : un moteur de secours, une clé d'API, Codex (une phase suivante
// ajoutera celui-ci quand il tourne). Un ancien fichier qui les garde n'est pas lu comme tel, et sa prochaine écriture les retire.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, posix, win32 } from "node:path";

export const ENGINES = ["claude-subscription"] as const;
type Engine = (typeof ENGINES)[number];
export type Settings = { clones: string; worktrees: string; bac: "on" | "off"; hotes: { hote: string; origine: string; ajoute: boolean }[]; engine: Engine };
export type Change = { clones?: string; worktrees?: string; hotes?: string[]; engine?: string };
export type Refusal = { refus: string; detail?: string };
type Guards = { clones?: string; worktrees?: string; hotes?: string[]; engine?: string; fallbackEngine?: unknown };

const isOneEngine = (value: unknown): value is Engine => ENGINES.includes(value as Engine);

export const BASE = [
  { hote: "anthropic.com", origine: "Anthropic — the model, through the Max connection" },
  { hote: "claude.ai", origine: "Anthropic — the model, through the Max connection" },
  { hote: "github.com", origine: "GitHub — the repository, the issues, the archives" },
  { hote: "githubusercontent.com", origine: "GitHub — the repository, the issues, the archives" },
];
export const OPEN_BY_THE_CHEF = "opened by you on this computer";
const HOST = /^(\*\.)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?)(:[1-9][0-9]{0,4})?$/;

const absolute = (path: string) => posix.isAbsolute(path) || win32.isAbsolute(path);

// Un fichier absent n'a rien gardé ; un fichier illisible (JSON corrompu) se dit, pour que l'écriture ne l'écrase pas.
function readGuards(file: string): Guards {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const readOne = JSON.parse(raw);
  if (typeof readOne !== "object" || readOne === null || Array.isArray(readOne)) throw new Error("the file does not hold an object");
  return readOne;
}

export function readSettingsOfTheStation(file: string, computed: { clone: string; worktrees: string }, withoutSandbox = false): Settings | Refusal {
  let guards: Guards;
  try {
    guards = readGuards(file);
  } catch (error) {
    return { refus: "the saved folders and hosts could not be read", detail: error instanceof Error ? error.message : String(error) };
  }
  const added = Array.isArray(guards.hotes) ? guards.hotes.filter((h): h is string => typeof h === "string") : [];
  return {
    clones: guards.clones ?? computed.clone,
    worktrees: guards.worktrees ?? computed.worktrees,
    bac: withoutSandbox ? "off" : "on",
    hotes: [...BASE.map((h) => ({ ...h, ajoute: false })), ...added.filter((h) => !BASE.some((s) => s.hote === h)).map((host) => ({ hote: host, origine: OPEN_BY_THE_CHEF, ajoute: true }))],
    // Ce sur quoi les cooks tournent : le seul moteur qui tourne, quoi que garde un ancien fichier.
    engine: ENGINES[0],
  };
}

export function writeSettingsOfTheStation(file: string, change: Change): { fait: string } | Refusal {
  let guards: Guards;
  try {
    guards = readGuards(file);
  } catch (error) {
    return { refus: "nothing was changed: the saved file could not be read", detail: error instanceof Error ? error.message : String(error) };
  }
  for (const key of ["clones", "worktrees"] as const) {
    const value = change[key];
    if (value === undefined) continue;
    if (typeof value !== "string" || !absolute(value)) return { refus: `the ${key} folder must be an absolute path`, detail: `“${String(value)}” is not one` };
    guards[key] = value;
  }
  if (change.hotes !== undefined) {
    const own: string[] = [];
    for (const raw of change.hotes) {
      const host = String(raw).trim().toLowerCase();
      if (!HOST.test(host)) return { refus: "not a host", detail: `“${host}”: expected a name (registry.npmjs.org), \`*.\` in front for its subdomains, \`:port\` behind for a port other than 443 and 80` };
      if (!own.includes(host)) own.push(host);
    }
    guards.hotes = own;
  }
  if (change.engine !== undefined && !isOneEngine(change.engine)) return { refus: "nothing was changed: not an engine that runs", detail: `“${String(change.engine)}”: the cooks run on ${ENGINES.join(", ")} only` };
  // What the cooks ignore is no longer kept: a file written when the app offered it loses it at its next write.
  delete guards.engine;
  delete guards.fallbackEngine;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(guards, null, 2));
    renameSync(`${file}.tmp`, file);
  } catch (error) {
    return { refus: "nothing was changed", detail: error instanceof Error ? error.message : String(error) };
  }
  return { fait: "saved on this computer" };
}
