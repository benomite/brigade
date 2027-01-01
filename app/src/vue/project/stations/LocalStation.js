// @ts-check

import { buttonAction } from "../../components/action-button/action-button.js";
import { created } from "../../components/element/element.js";
import { hover } from "../../components/hover/hover.js";
import { lineError } from "../../components/line-error/line-error.js";
import { rowOfSetting, saysOfSetting } from "../../components/setting/setting.js";
import { nameOf, WORDS } from "../../stations/engines.js";
import { levelOf } from "../../levels/levels.js";
import { READING, NOT_REACHED, THIS_COMPUTER } from "../../lexicon/lexicon.js";

/** @typedef {import("../../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../../projects/projects.ts").FoldersOfTheStation} Folders */
/** @typedef {Pick<import("../../../stations/stations.ts").StationVue, "id" | "nom" | "max">} Station */
/** @typedef {import("../../../settings-of-the-station.ts").EndpointShown} EndpointShown */
/** @typedef {{ choix: string, secours: string | null, offerts: readonly import("../../stations/engines.js").EngineShown[], endpoint?: EndpointShown | null }} EnginesOffered */
/** @typedef {"engine" | "fallbackEngine"} EngineSlot */
/** @typedef {{ baseUrl: string, model: string, key: string }} EndpointDraft */
/** @typedef {{ poste: string, projet: string, station?: Station | null, dossiers?: Folders, moteurs?: EnginesOffered, moteurDit?: import("../../components/setting/setting.js").Says, endpointFor?: EngineSlot, endpointDraft?: EndpointDraft }} StateOfTheStationLocale */
/** @typedef {{ engine?: string, fallbackEngine?: string | null, endpoint?: { baseUrl: string, model: string, key?: string } }} EngineChange */
export { READING };
export const CLONE = (/** @type {string} */ project) => `where ${THIS_COMPUTER}'s station keeps ${project}'s clone. The station chooses it: it is read here, it does not change`;
const WORKTREES = (/** @type {string} */ project) => `where ${THIS_COMPUTER}'s station puts the worktrees of ${project}'s cooks. Each cook writes only in its own. The station chooses it: it is read here, it does not change`;
const CONNECTION = {
  connectee: { dit: "connected", survol: "this station's Claude Code is signed in to your Max account: its cooks can run" },
  perdue: { dit: "lost", survol: "nothing cooks on this station until you log in again" },
  inconnue: { dit: "unknown", survol: "this station could not tell whether its Claude Code is signed in" },
};
const CONNECTION_KILLS = "not said";
const CONNECTION_KILLS_HOVER = "this station has not published its Claude connection: it is offline, or its version does not say it";
const ENDPOINT = "endpoint";
const ENDPOINT_WORDS = {
  row: "model endpoint",
  unset: "not set yet",
  keySaved: "key saved",
  address: "address",
  model: "model",
  key: "key",
  addressHint: "https://…/v1",
  modelHint: "the model's name",
  keyHint: "only if it needs one",
  keyKept: "saved, not shown: empty keeps it",
  save: "Try and save",
};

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

/** @typedef {{ moteur?: (change: EngineChange) => void, endpointChosen?: (slot: EngineSlot) => void, endpointTyped?: (draft: EndpointDraft) => void }} EngineGestures */

/**
 * @param {Fabrique} doc
 * @param {EndpointShown | null} saved
 * @param {EndpointDraft} draft
 * @param {EngineSlot | undefined} slot
 * @param {boolean} busy
 * @param {Required<EngineGestures>} gestures
 */
function endpointControls(doc, saved, draft, slot, busy, { moteur: change, endpointTyped: typed }) {
  const typing = { ...draft };
  /**
   * @param {keyof EndpointDraft} name
   * @param {string} label
   * @param {string} type
   * @param {string} hint
   */
  const input = (name, label, type, hint) => {
    const field = Object.assign(doc.createElement("input"), { type, ariaLabel: label, placeholder: hint, value: draft[name], disabled: busy, autocomplete: "off", spellcheck: false });
    field.addEventListener("input", () => {
      typing[name] = field.value;
      typed({ ...typing });
    });
    return field;
  };
  const address = input("baseUrl", ENDPOINT_WORDS.address, "text", ENDPOINT_WORDS.addressHint);
  const model = input("model", ENDPOINT_WORDS.model, "text", ENDPOINT_WORDS.modelHint);
  const key = input("key", ENDPOINT_WORDS.key, "password", saved?.key === true ? ENDPOINT_WORDS.keyKept : ENDPOINT_WORDS.keyHint);
  const save = () => {
    const given = key.value.trim();
    change({ ...(slot === undefined ? {} : { [slot]: ENDPOINT }), endpoint: { baseUrl: address.value.trim(), model: model.value.trim(), ...(given === "" ? {} : { key: given }) } });
  };
  return [address, model, key, buttonAction(doc, ENDPOINT_WORDS.save, save, { recommande: true })];
}

/**
 * @param {Fabrique} doc
 * @param {StateOfTheStationLocale} state
 * @param {EngineGestures} gestures
 */
function engines(doc, { moteurs: offered, moteurDit: said, endpointFor: slot, endpointDraft: draft }, { moteur: change = () => {}, endpointChosen: chosen = () => {}, endpointTyped: typed = () => {} }) {
  if (offered === undefined) return [];
  const saved = offered.endpoint ?? null;
  const busy = said !== undefined && "enCours" in said;
  /**
   * @param {EngineSlot} which
   * @param {string | null} value
   */
  const pick = (which, value) => (value === ENDPOINT && saved === null ? chosen(which) : change({ [which]: value }));
  const all = offered.offerts.filter((one) => one.lacks === undefined || one.id === offered.choix).map((one) => ({ value: one.id, text: one.name }));
  /**
   * @param {string} label
   * @param {{ value: string, text: string }[]} options
   * @param {string} current
   * @param {(value: string) => void} apply
   */
  const select = (label, options, current, apply) => {
    const field = Object.assign(doc.createElement("select"), { ariaLabel: label, disabled: busy });
    for (const { value, text } of options) field.append(Object.assign(doc.createElement("option"), { value, textContent: text }));
    field.value = current;
    field.addEventListener("change", () => field.value !== current && apply(field.value));
    return field;
  };
  const row2 = (/** @type {string} */ nom, /** @type {string} */ shown, /** @type {any} */ control, /** @type {any[]} */ dessous = []) =>
    row(doc, { nom, cle: "moteur", niveau: levelOf(doc, "moteur"), valeur: [created(doc, "span", shown)], controle: [control], dessous });
  const others = [{ value: "", text: WORDS.aucun }, ...offered.offerts.filter((one) => one.id !== offered.choix && (one.lacks === undefined || one.id === offered.secours)).map((one) => ({ value: one.id, text: one.name }))];
  const showsEndpoint = slot !== undefined || offered.choix === ENDPOINT || offered.secours === ENDPOINT;
  const saysBelow = said === undefined ? [] : saysOfSetting(doc, said);
  const endpointShown = saved === null ? [created(doc, "span", ENDPOINT_WORDS.unset)] : [created(doc, "span", `${saved.model} · ${saved.host}`), ...(saved.key ? [created(doc, "small", ENDPOINT_WORDS.keySaved)] : [])];
  const endpointTyping = draft ?? { baseUrl: saved?.baseUrl ?? "", model: saved?.model ?? "", key: "" };
  return [
    row2("engine", nameOf(offered.offerts, offered.choix), select("engine", all, slot === "engine" ? ENDPOINT : offered.choix, (value) => pick("engine", value))),
    row2("fallback engine", offered.secours === null ? WORDS.aucun : nameOf(offered.offerts, offered.secours), select("fallback engine", others, slot === "fallbackEngine" ? ENDPOINT : offered.secours ?? "", (value) => pick("fallbackEngine", value === "" ? null : value)), showsEndpoint ? [] : saysBelow),
    ...(showsEndpoint ? [row(doc, { nom: ENDPOINT_WORDS.row, cle: "moteur", niveau: levelOf(doc, "moteur"), valeur: endpointShown, controle: endpointControls(doc, saved, endpointTyping, slot, busy, { moteur: change, endpointChosen: chosen, endpointTyped: typed }), dessous: saysBelow })] : []),
  ];
}

/**
 * @param {Fabrique} doc
 * @param {StateOfTheStationLocale} state
 * @param {EngineGestures} [gestures]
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
