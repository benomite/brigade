// Les dossiers et la porte réseau de la station de cet ordinateur, tels que le chef les change sur sa page :
// un fichier de cette machine, à côté du fichier de l'app, jamais dans un dépôt. Il ne garde que ce que le
// chef a changé — un dossier, les hôtes qu'il ouvre en plus du socle et de ce que le dépôt déclare ; le reste se lit
// là où la station le calcule. Le fichier est relu à chaque lecture : ce qui est écrit se montre au rechargement.
// Le moteur de ses agents : seuls ceux qui tournent vraiment se choisissent — aujourd'hui l'abonnement Claude, `engine` et
// `fallbackEngine` aux valeurs de `ENGINES` (celles du runtime) (le second, autre que le premier, prend le relais quand le quota du premier est épuisé).
// Ce que les agents ignorent n'est plus un choix : une clé d'API, Codex (une phase suivante l'ajoutera quand il tourne). Un ancien
// fichier qui les garde n'est pas lu comme tel, et sa prochaine écriture les retire.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, posix, win32 } from "node:path";
import { ENGINES as RUNNING } from "../../runtime/src/engine/index.ts";

// The engines that really run are the runtime's `ENGINES`: the settings offer those and none other.
export const ENGINES: readonly string[] = RUNNING.map((one) => one.id);
export const ENGINES_SHOWN: { id: string; name: string }[] = RUNNING.map((one) => ({ id: one.id, name: one.name }));
type Engine = string;
// What the kitchen says of its engine in `en-service`: the one cooking now, whether it is the fallback, and until when (ms) the main engine is back.
export type Cooking = { id: string; fallback: boolean; until: number | null };
export type SettingsShown = Settings | (Settings & { engines: { id: string; name: string }[]; cooking?: Cooking });
export type Settings = { clones: string; worktrees: string; bac: "on" | "off"; hotes: { hote: string; origine: string; ajoute: boolean }[]; engine: Engine; fallbackEngine: Engine | null };
// `fallbackEngine: null` removes the fallback.
export type Change = { clones?: string; worktrees?: string; hotes?: string[]; engine?: string; fallbackEngine?: string | null };
export type Refusal = { refus: string; detail?: string };
type Guards = { clones?: string; worktrees?: string; hotes?: string[]; engine?: string; fallbackEngine?: unknown };

// `engines` is the registry; the tests pass a longer one.
const isOneEngine = (value: unknown, engines: readonly string[]): value is Engine => typeof value === "string" && engines.includes(value);
const mainOf = (guards: Guards, engines: readonly string[]): string => (isOneEngine(guards.engine, engines) ? guards.engine : (engines[0] as string));
const fallbackOf = (guards: Guards, engines: readonly string[]): string | null => (isOneEngine(guards.fallbackEngine, engines) && guards.fallbackEngine !== mainOf(guards, engines) ? guards.fallbackEngine : null);

export function readCooking(root: string): Cooking | undefined {
  try {
    const said = (JSON.parse(readFileSync(join(root, "en-service"), "utf8")) as { engine?: { id?: unknown; fallback?: unknown; until?: unknown } }).engine;
    if (typeof said?.id !== "string" || typeof said.fallback !== "boolean" || !(said.until === null || typeof said.until === "number")) return undefined;
    return { id: said.id, fallback: said.fallback, until: said.until };
  } catch { return undefined; }
}

// The settings with what the screen needs to offer them: the engines that run, and the one cooking now.
export function shownSettings(settings: Settings | Refusal, root: string): SettingsShown | Refusal {
  if ("refus" in settings) return settings;
  const cooking = readCooking(root);
  return { ...settings, engines: ENGINES_SHOWN, ...(cooking === undefined ? {} : { cooking }) };
}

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

export function readSettingsOfTheStation(file: string, computed: { clone: string; worktrees: string }, withoutSandbox = false, engines: readonly string[] = ENGINES): Settings | Refusal {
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
    // Ce sur quoi les agents tournent : un moteur qui tourne, quoi que garde un ancien fichier.
    engine: mainOf(guards, engines) as Engine,
    fallbackEngine: fallbackOf(guards, engines) as Engine | null,
  };
}

export function writeSettingsOfTheStation(file: string, change: Change, engines: readonly string[] = ENGINES): { fait: string } | Refusal {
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
  if (change.engine !== undefined && !isOneEngine(change.engine, engines)) return { refus: "nothing was changed: not an engine that runs", detail: `“${String(change.engine)}”: the agents run on ${engines.join(", ")} only` };
  const main = change.engine ?? mainOf(guards, engines);
  if (change.fallbackEngine !== undefined && change.fallbackEngine !== null && !isOneEngine(change.fallbackEngine, engines)) return { refus: "nothing was changed: not an engine that runs", detail: `“${String(change.fallbackEngine)}”: the fallback is one of ${engines.join(", ")}` };
  // What the agents ignore is no longer kept: a file written when the app offered it loses it at its next write.
  const fallback = change.fallbackEngine === undefined ? (isOneEngine(guards.fallbackEngine, engines) ? guards.fallbackEngine : null) : change.fallbackEngine;
  if (fallback === main) return { refus: "nothing was changed: the fallback is the main engine", detail: `“${main}” cannot be its own fallback` };
  const keepMain = change.engine !== undefined || isOneEngine(guards.engine, engines);
  delete guards.engine;
  delete guards.fallbackEngine;
  if (keepMain) guards.engine = main;
  if (fallback !== null) guards.fallbackEngine = fallback;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(guards, null, 2));
    renameSync(`${file}.tmp`, file);
  } catch (error) {
    return { refus: "nothing was changed", detail: error instanceof Error ? error.message : String(error) };
  }
  return { fait: "saved on this computer" };
}
