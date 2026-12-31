// Ce qu'une station écrit d'elle sur GitHub, tel que l'app le lit : un gist secret du compte du chef, avec
// `brigade-station.json` (écrit par la station seule) et `brigade-appairage.json` (écrit par l'app seule quand le chef a
// tapé le bon code) ; les projets que l'app lui demande et ce qu'elle en refuse sont deux fichiers de plus (wanted.ts).
// L'appairage porte aussi `fournit`, quand l'app de la machine appaire : `macos` plus ce que provides.ts détecte. L'app le
// reprend dans la demande de chaque projet ajouté (projects/projects.ts).
import { createHash } from "node:crypto";
import { capacitiesRead } from "../projects/request.ts";
export const FILE_STATION = "brigade-station.json";
export const FILE_PAIRING = "brigade-appairage.json";
export const FILE_TERMINAL = "terminal.json";
export type DocumentStation = {
  nom: string;
  machine: string;
  // Les cœurs de sa machine : l'app en tire le nombre de cooks qu'elle propose (projects/projects.ts).
  // Absents d'une station qui ne les publie pas encore.
  coeurs?: number;
  // Faux : elle ne fait tourner aucun cook — un téléphone. Une station qui ne le publie pas cuisine.
  cuisine?: false;
  version: string;
  projets: string[];
  signeDeVie: string;
  cadenceMs: number;
  arreteeLe: string | null;
  appairage: { empreinte: string; expireLe: string } | null;
  echus: string[];
} & StatesPublished;

export type UpdateBack = { visee: string; restauree: string; le: string; retourRate: boolean };
export type PublishedConnection = { etat: "connectee" | "perdue" | "inconnue"; depuis: string | null };
// The engine the station says is cooking now: what its `en-service` file holds as `engine` (runtime/src/update/in-service.ts).
export type PublishedEngine = { id: string; fallback: boolean; until: number | null };
export type StatesPublished = { miseAJour: UpdateBack | null; connexionMax: PublishedConnection | null; moteur?: PublishedEngine };

// Une version telle que la mise à jour les nomme : rien d'autre ne se pose dans une ligne.
const VERSION = /^[0-9][A-Za-z0-9.+~]{0,39}$/;
const STATES = ["connectee", "perdue", "inconnue"] as const;
const version = (value: unknown): value is string => typeof value === "string" && VERSION.test(value);

// Ce que le document d'une station dit de sa mise à jour et de sa connexion Max. Une station d'avant ces champs, ou qui les
// écrit mal, n'en dit rien.
function readStatesPublished(readOne: Record<string, unknown>): StatesPublished {
  const putting = readOne.miseAJour as Partial<Record<keyof UpdateBack, unknown>> | null | undefined;
  const connection = readOne.connexionMax as Partial<Record<keyof PublishedConnection, unknown>> | null | undefined;
  const engine = readOne.moteur as Partial<Record<keyof PublishedEngine, unknown>> | null | undefined;
  const engineSaid = engine !== null && typeof engine === "object" && text(engine.id) && engine.id !== "" && typeof engine.fallback === "boolean" && (engine.until === null || (typeof engine.until === "number" && Number.isFinite(engine.until)));
  return {
    ...(engineSaid ? { moteur: { id: (engine.id as string).slice(0, 100), fallback: engine.fallback as boolean, until: engine.until as number | null } } : {}),
    miseAJour:
      putting !== null && typeof putting === "object" && version(putting.visee) && version(putting.restauree) && date(putting.le)
        ? { visee: putting.visee, restauree: putting.restauree, le: putting.le, retourRate: putting.retourRate === true }
        : null,
    connexionMax:
      connection !== null && typeof connection === "object" && STATES.includes(connection.etat as (typeof STATES)[number])
        ? { etat: connection.etat as PublishedConnection["etat"], depuis: date(connection.depuis) ? connection.depuis : null }
        : null,
  };
}

// Les huit signes d'un code, dans l'alphabet de Crockford.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const LENGTH = 8;

// Le code tel qu'il se compare : sans blancs ni tirets, en majuscules, les
// lettres qu'on confond ramenées à leur chiffre. Null s'il n'a pas la forme d'un code.
export function normalize(tape: string): string | null {
  const signs = tape
    .toUpperCase()
    .replace(/[\s-]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  return signs.length === LENGTH && [...signs].every((sign) => ALPHABET.includes(sign)) ? signs : null;
}

export const fingerprint = (code: string): string => createHash("sha256").update(normalize(code) ?? code).digest("hex");
const text = (value: unknown): value is string => typeof value === "string";
const date = (value: unknown): value is string => text(value) && !Number.isNaN(Date.parse(value));

export function readDocument(raw: string): DocumentStation | { illisible: string } {
  let readOne: Record<string, unknown>;
  try {
    readOne = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return { illisible: "its state on GitHub is not JSON" };
  }
  if (readOne === null || typeof readOne !== "object" || readOne.brigade !== "station") return { illisible: "its state on GitHub is not a brigade station's" };
  const { nom: name, machine, coeurs: cores, cuisine: kitchen, version, projets: projects, signeDeVie: signOfLife, cadenceMs, arreteeLe: stoppedThe, appairage: pairing, echus } = readOne;
  if (!text(name) || !text(machine) || !text(version) || !date(signOfLife)) return { illisible: "its state on GitHub lacks its name, version or last sign of life" };
  if (!Array.isArray(projects) || !projects.every(text)) return { illisible: "its state on GitHub does not list its projects" };
  const code = pairing as { empreinte?: unknown; expireLe?: unknown } | null | undefined;
  return {
    nom: name,
    machine,
    ...(typeof cores === "number" && Number.isSafeInteger(cores) && cores > 0 ? { coeurs: cores } : {}),
    ...(kitchen === false ? { cuisine: false as const } : {}),
    version,
    projets: projects,
    signeDeVie: signOfLife,
    cadenceMs: typeof cadenceMs === "number" && cadenceMs > 0 ? cadenceMs : 60_000,
    arreteeLe: date(stoppedThe) ? stoppedThe : null,
    appairage: code !== null && typeof code === "object" && text(code.empreinte) && date(code.expireLe) ? { empreinte: code.empreinte, expireLe: code.expireLe } : null,
    echus: Array.isArray(echus) ? echus.filter(text) : [],
    ...readStatesPublished(readOne),
  };
}

export type PublishedTerminal = { port: number; addresses: string[]; fingerprint: string };

export function readTerminal(raw: string | undefined): PublishedTerminal | null {
  if (raw === undefined) return null;
  try {
    const { port, addresses, fingerprint: published } = (JSON.parse(raw) ?? {}) as Record<string, unknown>;
    const reachable = Array.isArray(addresses) ? addresses.filter((address): address is string => text(address) && address !== "") : [];
    if (typeof port !== "number" || !Number.isSafeInteger(port) || port < 1 || port > 65_535 || reachable.length === 0 || !text(published) || published === "") return null;
    return { port, addresses: reachable, fingerprint: published };
  } catch {
    return null;
  }
}

export type DocumentPairing = { appaireeLe: string; empreinte: string; fournit?: string[] };

export function documentOfPairing(pairing: DocumentPairing): string {
  const provides = capacitiesRead(pairing.fournit);
  return `${JSON.stringify({ appaireeLe: pairing.appaireeLe, empreinte: pairing.empreinte, ...(provides.length === 0 ? {} : { fournit: provides }) }, null, 2)}\n`;
}

export function readPairing(raw: string | undefined): DocumentPairing | null {
  if (raw === undefined) return null;
  try {
    const { appaireeLe: pairedThe, empreinte: fingerprint, fournit: provides } = (JSON.parse(raw) ?? {}) as Record<string, unknown>;
    if (!date(pairedThe) || !text(fingerprint)) return null;
    const capacities = capacitiesRead(provides);
    return { appaireeLe: pairedThe, empreinte: fingerprint, ...(capacities.length === 0 ? {} : { fournit: capacities }) };
  } catch {
    return null;
  }
}
