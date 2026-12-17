// @ts-check
// La station locale : sur l'onglet Stations, dans « Details » de la carte de cet ordinateur (stations-tab/). Ce que la
// station de cet ordinateur a de plus que les autres : ses dossiers — le clone du projet et les worktrees de ses cooks
// —, son bac à sable — les tickets ordinaires qu'elle y prend, et combien de cooks à la fois — et sa connexion à
// Claude. Une autre station n'en montre que sa connexion à Claude, telle qu'elle la publie (`connexionALaStation`).
// Chaque réglage est une rangée de components/setting. Un contrôle s'applique dès qu'il change (pas de « Save ») : tant
// que le changement est en route, sa rangée le dit et les contrôles du bac à sable attendent ; refusé, le refus se lit
// sous elle, et le contrôle, relu, revient à la valeur en vigueur. Tous vivent sur cette machine : aucun n'ouvre de PR.
// Le bac à sable se règle comme sous « this machine » dans Settings, la connexion se refait par le login de la panne de
// la station.
// Ce module ne touche ni `document` ni le pont : la vue lui donne une fabrique (bricks.js), l'état lu et les gestes.

import { block, hover } from "../../bricks.js";
import { lineError } from "../../components/line-error/line-error.js";
import { rowOfSetting, saysOfSetting } from "../../components/setting/setting.js";
import { nameOf, WORDS } from "../../engine/engines.js";
import { levelOf } from "../../levels.js";
import { READING, NOT_REACHED, THIS_COMPUTER } from "../../lexicon.js";

/** @typedef {import("../../bricks.js").Fabrique} Fabrique */
/** @typedef {import("../../../projects/projects.ts").FoldersOfTheStation} Folders */
/** @typedef {Pick<import("../../../stations/stations.ts").StationVue, "id" | "nom" | "max">} Station */
/** @typedef {{ choix: string, secours: string | null, offerts: readonly import("../../engine/engines.js").EngineShown[] }} EnginesOffered */
/**
 * Ce que le bloc montre. `poste` : le nom que l'écran donne à cet ordinateur (« this Mac »). `station` : la station de
 * cet ordinateur telle que GitHub la publie — indéfinie tant qu'elle n'est pas lue, nulle quand cet appareil n'en a pas
 * (un téléphone) : le bloc le dit alors en une ligne. `dossiers`, `ordinaires` : leur dernière lecture —
 * indéfinie, elle est en route ; `ordinaires` nul : le projet ne cuit pas sur cet ordinateur. `refusOrdinaires` : pourquoi
 * le bac à sable ne s'est pas lu. `reglageDit` : ce que le dernier changement du bac à sable a rendu, sous la rangée
 * qu'il touche — en route, ou refusé.
 * @typedef {{
 *   poste: string,
 *   projet: string,
 *   station?: Station | null,
 *   dossiers?: Folders,
 *   moteurs?: EnginesOffered,
 *   moteurDit?: import("../../components/setting/setting.js").Says,
 * }} StateOfTheStationLocale
 */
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

// Une rangée de réglage (components/setting) : `cle`, la clé de sa table de niveaux, que l'étiquette dit déjà — la vue et
// les tests retrouvent la rangée par elle. `dessous` : ce qu'elle a rendu.
/** @param {Fabrique} doc @param {{ nom: string, cle: string, niveau: any, valeur: any[], controle?: any[], dessous?: any[] }} ligne */
function row(doc, { nom: name, cle: key, niveau: level, valeur: value, controle: control = [], dessous: below = [] }) {
  return rowOfSetting(doc, { nom: name, cle: key, niveau: level, valeur: value, controle: control, dessous: below });
}

// Les deux dossiers : un chemin chacun, ce qu'il est au survol. Ils ne se changent pas.
/** @param {Fabrique} doc @param {StateOfTheStationLocale} etat */
function folders(doc, { projet: project, dossiers: readOnes }) {
  if (readOnes === undefined) return [row(doc, { nom: "folders", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [block(doc, "span", READING)] })];
  if ("refus" in readOnes) return [row(doc, { nom: "folders", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [lineError(doc, NOT_REACHED("folders"), [readOnes.refus, readOnes.detail ?? ""].filter(Boolean).join(", "))] })];
  return [
    row(doc, { nom: "clone folder", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [block(doc, "span", readOnes.clone, "mono"), hover(doc, CLONE(project))] }),
    row(doc, { nom: "worktrees folder", cle: "dossier", niveau: levelOf(doc, "dossier"), valeur: [block(doc, "span", readOnes.worktrees, "mono"), hover(doc, WORKTREES(project))] }),
  ];
}

/** @param {Fabrique} doc @param {Station | undefined} station */
function connection(doc, station) {
  const max = station?.max ?? null;
  const seenOne = max === null ? { dit: station === undefined ? READING : CONNECTION_KILLS, survol: CONNECTION_KILLS_HOVER } : CONNECTION[max];
  const value = block(doc, "span", seenOne.dit);
  if (max !== null) value.dataset.etat = max;
  return row(doc, { nom: "Claude connection", cle: "claude", niveau: levelOf(doc, "claude"), valeur: [value, ...(station === undefined ? [] : [hover(doc, seenOne.survol)])], controle: [] });
}

// Le moteur et son secours : une liste chacun, des moteurs qui tournent (`offerts`) et d'eux seuls ; le secours peut n'être aucun.
// Le contrôle s'applique dès qu'il change ; son résultat se lit sous les deux rangées.
/** @param {Fabrique} doc @param {StateOfTheStationLocale} state @param {{ moteur?: (change: { engine?: string, fallbackEngine?: string | null }) => void }} gestures */
function engines(doc, { moteurs: offered, moteurDit: said }, { moteur: change = () => {} }) {
  if (offered === undefined) return [];
  // An engine this computer cannot cook on is not offered; the one already chosen stays in its list, so the row still reads true.
  const all = offered.offerts.filter((one) => one.lacks === undefined || one.id === offered.choix).map((one) => ({ value: one.id, text: one.name }));
  /** @param {string} label @param {{ value: string, text: string }[]} options @param {string} current @param {(value: string) => void} apply */
  const select = (label, options, current, apply) => {
    const field = Object.assign(doc.createElement("select"), { ariaLabel: label, disabled: said !== undefined && "enCours" in said });
    for (const { value, text } of options) field.append(Object.assign(doc.createElement("option"), { value, textContent: text }));
    field.value = current;
    field.addEventListener("change", () => field.value !== current && apply(field.value));
    return field;
  };
  const row2 = (/** @type {string} */ nom, /** @type {string} */ shown, /** @type {any} */ control, /** @type {any[]} */ dessous = []) =>
    row(doc, { nom, cle: "moteur", niveau: levelOf(doc, "moteur"), valeur: [block(doc, "span", shown)], controle: [control], dessous });
  const others = [{ value: "", text: WORDS.aucun }, ...offered.offerts.filter((one) => one.id !== offered.choix && (one.lacks === undefined || one.id === offered.secours)).map((one) => ({ value: one.id, text: one.name }))];
  return [
    row2("engine", nameOf(offered.offerts, offered.choix), select("engine", all, offered.choix, (value) => change({ engine: value }))),
    row2("fallback engine", offered.secours === null ? WORDS.aucun : nameOf(offered.offerts, offered.secours), select("fallback engine", others, offered.secours ?? "", (value) => change({ fallbackEngine: value === "" ? null : value })), said === undefined ? [] : saysOfSetting(doc, said)),
  ];
}

// Les lignes de cet ordinateur : ses dossiers, son moteur, sa connexion à Claude — chacune une rangée de réglage.
/** @param {Fabrique} doc @param {StateOfTheStationLocale} state @param {Parameters<typeof engines>[2]} [gestures] @returns {any[]} */
export function linesOfTheStationLocale(doc, state, gestures = {}) {
  const station = state.station === null ? undefined : state.station;
  return [...folders(doc, state), ...engines(doc, state, gestures), connection(doc, station)];
}

// La connexion à Claude d'une autre station, telle qu'elle la publie : elle se refait sur sa machine, pas d'ici.
/** @param {Fabrique} doc @param {Station} station */
export function connectionAtTheStation(doc, station) {
  return connection(doc, station);
}
