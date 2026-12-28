// @ts-check

import { created } from "../../components/element/element.js";
import { hover } from "../../components/hover/hover.js";
import { lineError } from "../../components/line-error/line-error.js";
import { rowOfSetting, saysOfSetting } from "../../components/setting/setting.js";
import { nameOf, WORDS } from "../../stations/engines.js";
import { levelOf } from "../../components/levels/levels.js";
import { READING, NOT_REACHED, THIS_COMPUTER } from "../../lexicon/lexicon.js";

/** @typedef {import("../../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../../projects/projects.ts").FoldersOfTheStation} Folders */
/** @typedef {Pick<import("../../../stations/stations.ts").StationVue, "id" | "nom" | "max">} Station */
/** @typedef {{ choix: string, secours: string | null, offerts: readonly import("../../stations/engines.js").EngineShown[] }} EnginesOffered */
/** @typedef {{ poste: string, projet: string, station?: Station | null, dossiers?: Folders, moteurs?: EnginesOffered, moteurDit?: import("../../components/setting/setting.js").Says, }} StateOfTheStationLocale */
export { READING };
export const CLONE = (/** @type {string} */ project) => `where ${THIS_COMPUTER}'s station keeps ${project}'s clone. The station chooses it: it is read here, it does not change`;
export const WORKTREES = (/** @type {string} */ project) => `where ${THIS_COMPUTER}'s station puts the worktrees of ${project}'s cooks. Each cook writes only in its own. The station chooses it: it is read here, it does not change`;
export const CONNECTION = {
  connectee: { dit: "connected", survol: "this station's Claude Code is signed in to your Max account: its cooks can run" },
  perdue: { dit: "lost", survol: "nothing cooks on this station until you log in again" },
  inconnue: { dit: "unknown", survol: "this station could not tell whether its Claude Code is signed in" },
};
export const CONNECTION_KILLS = "not said";
export const CONNECTION_KILLS_HOVER = "this station has not published its Claude connection: it is offline, or its version does not say it";

/**
 * @param {Fabrique} doc
 * @param {{ nom: string, cle: string, niveau: any, valeur: any[], controle?: any[], dessous?: any[] }} ligne
 */
function row(doc, { nom: name, cle: key, niveau: level, valeur: value, controle: control = [], dessous: below = [] }) {
  return rowOfSetting(doc, { nom: name, cle: key, niveau: level, valeur: value, controle: control, dessous: below });
}

/**
 * @param {Fabrique} doc
 * @param {StateOfTheStationLocale} etat
 */
function folders(doc, { projet: project, dossiers: readOnes }) {
  if (readOnes === undefined) return [row(doc, { nom: "folders", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [created(doc, "span", READING)] })];
  if ("refus" in readOnes) return [row(doc, { nom: "folders", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [lineError(doc, NOT_REACHED("folders"), [readOnes.refus, readOnes.detail ?? ""].filter(Boolean).join(", "))] })];
  return [
    row(doc, { nom: "clone folder", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [created(doc, "span", readOnes.clone, "mono"), hover(doc, CLONE(project))] }),
    row(doc, { nom: "worktrees folder", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [created(doc, "span", readOnes.worktrees, "mono"), hover(doc, WORKTREES(project))] }),
  ];
}

/**
 * @param {Fabrique} doc
 * @param {Station | undefined} station
 */
function connection(doc, station) {
  const max = station?.max ?? null;
  const seenOne = max === null ? { dit: station === undefined ? READING : CONNECTION_KILLS, survol: CONNECTION_KILLS_HOVER } : CONNECTION[max];
  const value = created(doc, "span", seenOne.dit);
  if (max !== null) value.dataset.etat = max;
  return row(doc, { nom: "Claude connection", cle: "claude", niveau: levelOf(doc, "claude"), valeur: [value, ...(station === undefined ? [] : [hover(doc, seenOne.survol)])], controle: [] });
}

/**
 * @param {Fabrique} doc
 * @param {StateOfTheStationLocale} state
 * @param {{ moteur?: (change: { engine?: string, fallbackEngine?: string | null }) => void }} gestures
 */
function engines(doc, { moteurs: offered, moteurDit: said }, { moteur: change = () => {} }) {
  if (offered === undefined) return [];
  const all = offered.offerts.filter((one) => one.lacks === undefined || one.id === offered.choix).map((one) => ({ value: one.id, text: one.name }));
  /**
 * @param {string} label
 * @param {{ value: string, text: string }[]} options
 * @param {string} current
 * @param {(value: string) => void} apply
 */
  const select = (label, options, current, apply) => {
    const field = Object.assign(doc.createElement("select"), { ariaLabel: label, disabled: said !== undefined && "enCours" in said });
    for (const { value, text } of options) field.append(Object.assign(doc.createElement("option"), { value, textContent: text }));
    field.value = current;
    field.addEventListener("change", () => field.value !== current && apply(field.value));
    return field;
  };
  const row2 = (/** @type {string} */ nom, /** @type {string} */ shown, /** @type {any} */ control, /** @type {any[]} */ dessous = []) =>
    row(doc, { nom, cle: "moteur", niveau: levelOf(doc, "moteur"), valeur: [created(doc, "span", shown)], controle: [control], dessous });
  const others = [{ value: "", text: WORDS.aucun }, ...offered.offerts.filter((one) => one.id !== offered.choix && (one.lacks === undefined || one.id === offered.secours)).map((one) => ({ value: one.id, text: one.name }))];
  return [
    row2("engine", nameOf(offered.offerts, offered.choix), select("engine", all, offered.choix, (value) => change({ engine: value }))),
    row2("fallback engine", offered.secours === null ? WORDS.aucun : nameOf(offered.offerts, offered.secours), select("fallback engine", others, offered.secours ?? "", (value) => change({ fallbackEngine: value === "" ? null : value })), said === undefined ? [] : saysOfSetting(doc, said)),
  ];
}

/**
 * @param {Fabrique} doc
 * @param {StateOfTheStationLocale} state
 * @param {Parameters<typeof engines>[2]} [gestures]
 * @returns {any[]}
 */
export function linesOfTheStationLocale(doc, state, gestures = {}) {
  const station = state.station === null ? undefined : state.station;
  return [...folders(doc, state), ...engines(doc, state, gestures), connection(doc, station)];
}

/**
 * @param {Fabrique} doc
 * @param {Station} station
 */
export function connectionAtTheStation(doc, station) {
  return connection(doc, station);
}
