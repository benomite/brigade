// @ts-check

import { buttonAction } from "../components/action-button/action-button.js";
import { created } from "../components/element/element.js";
import { lineError } from "../components/line-error/line-error.js";
import { THIS_COMPUTER, RECORDING } from "../lexicon/lexicon.js";
import { OUTSIDE_LINE_SINCE } from "./choice-station.js";
import { nameOfRun } from "./engines.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../stations/stations.ts").StationVue} StationVue */
/** @typedef {{ cle: string, nom: string, horsLigne: boolean, recommande: boolean, hote?: string, absente?: string, refus?: string }} Choice */

export const HERE = "ici";

/**
 * @param {string} engine
 * @param {string} project
 * @param {readonly string[]} allowed
 */
export const ENGINE_NOT_ALLOWED = (engine, project, allowed) => `its engine, ${nameOfRun(engine)}, is not one ${project} allows (${allowed.length === 0 ? "none" : allowed.map(nameOfRun).join(", ")})`;

/**
 * @param {StationVue} station
 * @param {string} project
 * @param {string} repository
 * @param {readonly string[] | null} allowed
 * @returns {string | undefined}
 */
function refusalOf(station, project, repository, allowed) {
  const said = station.refusals?.find(({ repo }) => repo.toLowerCase() === repository.toLowerCase())?.reason;
  if (said !== undefined) return said;
  if (allowed !== null && station.moteur !== undefined && !allowed.includes(station.moteur.id)) return ENGINE_NOT_ALLOWED(station.moteur.id, project, allowed);
  return undefined;
}

/**
 * @param {{ ici: boolean, hote?: string, serveur?: string, projet?: string, depot?: string, stations?: readonly StationVue[], locale?: string | null, moteurs?: readonly string[] | null }} offerts
 * @returns {Choice[]}
 */
export function choiceOfStation({ ici: here, hote: host = "", serveur: server, projet: project = "", depot: repository = "", stations = [], locale = null, moteurs: allowed = null }) {
  const own = here ? [{ cle: HERE, nom: THIS_COMPUTER, horsLigne: false, recommande: server === undefined, ...(host === "" ? {} : { hote: host }) }] : [];
  const others = stations
    .filter((station) => station.id !== locale && station.cuisine !== false && station.etat === "en-ligne" && !station.projets.includes(project))
    .map((station) => ({ station, refus: refusalOf(station, project, repository, allowed) }));
  const offered = others.filter(({ refus }) => refus === undefined);
  const recommended = (offered.find(({ station }) => station.nom === server) ?? (own.length === 0 ? offered[0] : undefined))?.station.id;
  return [
    ...own,
    ...[...offered, ...others.filter(({ refus }) => refus !== undefined)].map(({ station, refus }) => ({ cle: station.id, nom: station.nom, horsLigne: false, recommande: station.id === recommended, ...(refus === undefined ? {} : { refus }) })),
  ];
}

/**
 * @param {readonly StationVue[]} destinations
 * @param {{ locale?: string | null, ordinateur: (station: StationVue) => boolean }} lu
 * @returns {Choice[]}
 */
export function choiceOfDisplacement(destinations, { locale, ordinateur: computer }) {
  const here = destinations.filter(({ id }) => id === locale);
  const others = destinations.filter(({ id }) => id !== locale);
  const order = [...here, ...others.filter(({ etat: state }) => state === "en-ligne"), ...others.filter(({ etat: state }) => state !== "en-ligne")];
  const recommended = order.find(({ etat: state }) => state === "en-ligne")?.id;
  return order.map((station) => {
    const outsideLine = station.etat !== "en-ligne";
    return {
      cle: station.id,
      nom: station.id === locale ? THIS_COMPUTER : station.nom,
      horsLigne: outsideLine,
      recommande: station.id === recommended,
      ...(station.id === locale ? { hote: station.nom } : {}),
      ...(outsideLine ? { absente: OUTSIDE_LINE_SINCE(station.dit, station.nom, computer(station)) } : {}),
    };
  });
}

/**
 * @param {Fabrique} doc
 * @param {{ choix: readonly Choice[], enCours?: string, refus?: { ligne: string, detail: string } }} etat
 * @param {(choice: Choice) => void} choose
 */
export function setTheChoice(doc, { choix: choice, enCours: inProgress, refus: refusal }, choose) {
  const list = created(doc, "ul");
  list.className = "choix-de-station";
  list.append(
    ...choice.map((oneOf) => {
      const line = created(doc, "li");
      line.dataset.choix = oneOf.cle;
      line.dataset.horsLigne = String(oneOf.horsLigne);
      const action = buttonAction(doc, oneOf.nom, () => choose(oneOf), { recommande: oneOf.recommande });
      const button = action.children?.[0];
      if (button !== undefined) button.disabled = inProgress !== undefined || oneOf.refus !== undefined;
      line.append(action);
      if (oneOf.hote !== undefined) line.append(Object.assign(created(doc, "span", oneOf.hote), { className: "hote mono" }));
      const note = inProgress === oneOf.cle ? RECORDING : (oneOf.refus ?? oneOf.absente);
      if (note !== undefined) line.append(Object.assign(created(doc, "span", note), { className: "dit" }));
      return line;
    }),
  );
  return [list, ...(refusal === undefined ? [] : [lineError(doc, refusal.ligne, refusal.detail, { classe: "erreur", alerte: true })])];
}
