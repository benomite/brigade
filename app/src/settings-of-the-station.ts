// Les dossiers et la porte réseau de la station de cet ordinateur, tels que le chef les change sur sa page :
// un fichier de cette machine, à côté du fichier de l'app, jamais dans un dépôt. Il ne garde que ce que le
// chef a changé — un dossier, les hôtes qu'il ouvre en plus du socle et de ce que le dépôt déclare ; le reste se lit
// là où la station le calcule. Le fichier est relu à chaque lecture : ce qui est écrit se montre au rechargement.
// Le moteur de ses agents : `engine` et `fallbackEngine` aux valeurs de `ENGINES` du runtime (le second, autre que le premier,
// prend le relais quand le quota du premier est épuisé). Un moteur qui ne tourne pas n'est plus un choix : la prochaine écriture le retire.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix, win32 } from "node:path";
import { CODEX_SHOWN, ENDPOINT_SHOWN, ENGINES_SHOWN } from "../../runtime/src/shared/engines-shown.ts";
import { versionOf } from "./engine/codex.ts";
import { tryTheEndpoint, type EndpointTried, type TryAnswer } from "./engine/endpoint.ts";
import { isOneMac } from "./platform.ts";
import { codexSafeguards, missingSafeguard } from "../../runtime/src/shared/engine-safeguards.ts";
import { writeSecret } from "../../runtime/src/engine/codex/permissions.ts";

// The engines that really run are the runtime's `ENGINES`: the settings offer those and none other.
export const ENGINES: readonly string[] = ENGINES_SHOWN.map((one) => one.id);
export { ENGINES_SHOWN } from "../../runtime/src/shared/engines-shown.ts";

// The engine the kitchen says is cooking (`en-service`), and the engines as the settings offer them: `lacks` says why this
// computer cannot cook on one (the safeguard it cannot supply), when it cannot.
export type Cooking = { id: string; fallback: boolean; until: number | null };
export type EngineOffered = { id: string; name: string; lacks?: string };
export function readCooking(root: string): Cooking | undefined {
  try {
    const said = (JSON.parse(readFileSync(join(root, "en-service"), "utf8")) as { engine?: { id?: unknown; fallback?: unknown; until?: unknown } }).engine;
    return typeof said?.id === "string" && typeof said.fallback === "boolean" && (said.until === null || typeof said.until === "number") ? { id: said.id, fallback: said.fallback, until: said.until } : undefined;
  } catch { return undefined; }
}
export function shownSettings<T extends object>(settings: T, root: string, lacks: (id: string) => string | null = () => null): T | (T & { engines: EngineOffered[]; cooking?: Cooking }) {
  const cooking = readCooking(root);
  const engines = ENGINES_SHOWN.map((one) => ({ ...one, ...(lacks(one.id) === null ? {} : { lacks: lacks(one.id) as string }) }));
  return "refus" in settings ? settings : { ...settings, engines, ...(cooking === undefined ? {} : { cooking }) };
}
// Why this computer cannot cook on an engine, in the words of `missingSafeguard`, or null: only the engines run by the Codex CLI (Codex, the model endpoint) can lack one here (its CLI, its
// platform, a sandbox to enter); the kitchen refuses it at each launch, so the settings neither offer it nor take it. The CLI is probed
// once a minute at most. `enclosure`: a sandbox can be entered, which off macOS the kitchen's launch tries for real.
export function lacksOfEngine(binary: string, platform: NodeJS.Platform = process.platform, probe: (binary: string) => string | null = versionOf): (id: string) => string | null {
  let probed: { at: number; version: string | null } | undefined;
  return (id) => {
    if (id !== CODEX_SHOWN.id && id !== ENDPOINT_SHOWN.id) return null;
    if (probed === undefined || Date.now() - probed.at > 60_000) probed = { at: Date.now(), version: isOneMac(platform) ? null : probe(binary) };
    return missingSafeguard({ name: "Codex", safeguards: codexSafeguards({ version: probed.version, platform, enclosure: !isOneMac(platform) }) });
  };
}

// A change that names an engine this computer cannot cook on is refused, with the safeguard that is missing.
export function rejectsWhatLacks(change: Change, lacks: (id: string) => string | null): Refusal | null {
  for (const id of [change.engine, change.fallbackEngine]) {
    const why = typeof id === "string" ? lacks(id) : null;
    if (why !== null) return { refus: "nothing was changed: this computer cannot cook on that engine", detail: why };
  }
  return null;
}

export type SettingsShown = Settings & { engines: { id: string; name: string; lacks?: string }[]; cooking?: { id: string; fallback: boolean; until: number | null } };
export type EndpointShown = { baseUrl: string; host: string; model: string; key: boolean };
export type Settings = { clones: string; worktrees: string; bac: "on" | "off"; hotes: { hote: string; origine: string; ajoute: boolean }[]; engine: string; fallbackEngine: string | null; endpoint: EndpointShown | null };
export type EndpointChange = { baseUrl: string; model: string; key?: string };
// `fallbackEngine: null` removes the fallback.
export type Change = { clones?: string; worktrees?: string; hotes?: string[]; engine?: string; fallbackEngine?: string | null; endpoint?: EndpointChange };
export type Refusal = { refus: string; detail?: string };
type Guards = { clones?: string; worktrees?: string; hotes?: string[]; engine?: string; fallbackEngine?: unknown; endpoint?: { baseUrl?: unknown; model?: unknown; keyFile?: unknown } };

const ENDPOINT_KEY_FILE = "endpoint-key";
const textOf = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
const hostOf = (url: string): string | null => {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.host : null;
  } catch { return null; }
};
function endpointOf(guards: Guards): EndpointShown | null {
  const baseUrl = textOf(guards.endpoint?.baseUrl), model = textOf(guards.endpoint?.model);
  const host = baseUrl === null ? null : hostOf(baseUrl);
  return baseUrl === null || host === null || model === null ? null : { baseUrl, host, model, key: textOf(guards.endpoint?.keyFile) !== null };
}
function askedEndpoint(guards: Guards, change: EndpointChange): { baseUrl: string; model: string; key: string | null; keptKeyFile: string | null } | Refusal {
  const baseUrl = textOf(change.baseUrl), model = textOf(change.model);
  if (baseUrl === null || hostOf(baseUrl) === null) return { refus: "nothing was saved: the address must be an http(s) URL", detail: `“${String(change.baseUrl)}” is not one` };
  if (model === null) return { refus: "nothing was saved: the model endpoint needs the name of its model" };
  const saved = endpointOf(guards);
  const keptKeyFile = saved?.host === hostOf(baseUrl) ? textOf(guards.endpoint?.keyFile) : null;
  return { baseUrl, model, key: textOf(change.key), keptKeyFile };
}

// `engines` is the registry; the tests pass a longer one.
const isOneEngine = (value: unknown, engines: readonly string[]): value is string => typeof value === "string" && engines.includes(value);
const mainOf = (guards: Guards, engines: readonly string[]): string => (isOneEngine(guards.engine, engines) ? guards.engine : (engines[0] as string));
const fallbackOf = (guards: Guards, engines: readonly string[]): string | null => (isOneEngine(guards.fallbackEngine, engines) && guards.fallbackEngine !== mainOf(guards, engines) ? guards.fallbackEngine : null);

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
    engine: mainOf(guards, engines) as string,
    fallbackEngine: fallbackOf(guards, engines) as string | null,
    endpoint: endpointOf(guards),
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
  const saved = isOneEngine(guards.fallbackEngine, engines) ? guards.fallbackEngine : null;
  // Choosing the saved fallback as the engine swaps them: the previous main engine becomes the fallback.
  const fallback = change.fallbackEngine === undefined ? (saved === main && change.engine !== undefined ? mainOf(guards, engines) : saved) : change.fallbackEngine;
  if (fallback === main) return { refus: "nothing was changed: the fallback is the main engine", detail: `“${main}” cannot be its own fallback` };
  const endpoint = change.endpoint === undefined ? null : askedEndpoint(guards, change.endpoint);
  if (endpoint !== null && "refus" in endpoint) return endpoint;
  if ([change.engine, change.fallbackEngine].includes(ENDPOINT_SHOWN.id) && endpoint === null && endpointOf(guards) === null) return { refus: "nothing was changed: the model endpoint has no address and model yet", detail: "give them, then try and save" };
  const keepMain = change.engine !== undefined || isOneEngine(guards.engine, engines);
  delete guards.engine;
  delete guards.fallbackEngine;
  if (keepMain) guards.engine = main;
  if (fallback !== null) guards.fallbackEngine = fallback;
  const keyFile = join(dirname(file), ENDPOINT_KEY_FILE);
  try {
    mkdirSync(dirname(file), { recursive: true });
    if (endpoint !== null) {
      if (endpoint.key !== null) writeSecret(keyFile, endpoint.key);
      const kept = endpoint.key === null ? endpoint.keptKeyFile : keyFile;
      if (kept !== keyFile) rmSync(keyFile, { force: true });
      guards.endpoint = { baseUrl: endpoint.baseUrl, model: endpoint.model, ...(kept === null ? {} : { keyFile: kept }) };
    }
    writeFileSync(`${file}.tmp`, JSON.stringify(guards, null, 2));
    renameSync(`${file}.tmp`, file);
  } catch (error) {
    return { refus: "nothing was changed", detail: error instanceof Error ? error.message : String(error) };
  }
  return { fait: "saved on this computer" };
}

export async function tryThenWrite(file: string, change: Change, tryOne: (tried: EndpointTried) => Promise<TryAnswer> = tryTheEndpoint): Promise<{ fait: string } | Refusal> {
  if (change.endpoint === undefined) return writeSettingsOfTheStation(file, change);
  let guards: Guards;
  try {
    guards = readGuards(file);
  } catch (error) {
    return { refus: "nothing was changed: the saved file could not be read", detail: error instanceof Error ? error.message : String(error) };
  }
  const asked = askedEndpoint(guards, change.endpoint);
  if ("refus" in asked) return asked;
  let key = asked.key;
  try {
    key ??= asked.keptKeyFile === null ? null : textOf(readFileSync(asked.keptKeyFile, "utf8"));
  } catch (error) {
    return { refus: "nothing was saved: the saved key could not be read", detail: error instanceof Error ? error.message : String(error) };
  }
  const answer = await tryOne({ baseUrl: asked.baseUrl, model: asked.model, key });
  if (!answer.answers) return { refus: `nothing was saved: ${answer.line}` };
  const done = writeSettingsOfTheStation(file, change);
  return "refus" in done ? done : { fait: `${answer.line} · ${done.fait}` };
}
