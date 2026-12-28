// @ts-check L'onglet Stations d'un projet : qui le cuit, est-ce que ça marche, comment le changer. Ce module tient ce que l'onglet dit, sans rien poser : la vue lui donne ce qu'elle a lu, il rend un état. - Les stations qui servent le projet : celles que sa cuisson nomme (cooking.ts), sauf celle qui le refuse, dont la   carte dit pourquoi, et celles qui le disent dans leur document sur GitHub (`StationVue.projets`). Une station qui ne   le sert pas n'est nommée que comme l'origine d'un déménagement en cours. Celle de cet ordinateur le sert quand sa   liste de projets servis porte son dépôt, quoi que dise sa ligne de cuisson. - La ligne du haut, dans exactement un de cinq états : `cuit`, `deplacement`, `eteint`, `hors-ligne`, `personne`.   Seul `cuit` est vert. - Le déménagement suivi : celui que les stations publient (`demenagementDe`), sinon celui que le chef vient de   demander d'ici, tant que la station visée ne le sert pas. Pas fini au bout d'une minute, il dit ce qui le bloque.

import { durationInClear } from "../project/delay.js";
import { THIS_COMPUTER } from "../lexicon.js";

/** @typedef {import("../../stations/stations.ts").StationVue} StationVue */
/** @typedef {import("../../projects/projects.ts").MoveInProgress} MoveInProgress */

/** @typedef {"ici" | "box" | "ordinateur"} Kind */
/** @typedef {"en-ligne" | "hors-ligne" | "illisible" | "refuse" | "demarre" | "redemarre"} StateOfStation */
/** @typedef {{ id: string, nom: string, prise?: string, ici: boolean, sorte: Kind, etat: StateOfStation, dit: string, note?: string, lacks?: string, moteur?: { id: string, fallback: boolean, until: number | null } }} Serving */
/** @typedef {{ de: string, vers: string, depuis: number, etape: "demandee" | "acceptee" | "remise", dit: string, deEnLigne: boolean, versEnLigne: boolean }} Displacement */
/**
 * @typedef {{ etat: "cuit", vert: true, stations: string[] }
 *   | { etat: "deplacement", vert: false, de: string, vers: string, attend: string, depuis: number, bloque: string | null }
 *   | { etat: "eteint", vert: false, dit: string, releve: string, servi: boolean }
 *   | { etat: "hors-ligne", vert: false, station: string, ici: boolean, sorte: Kind, dit: string, illisible: boolean }
 *   | { etat: "redemarre", vert: false, station: string, dit: string }
 *   | { etat: "personne", vert: false, fire?: number }} Top
 */

export const ONE_MINUTE_MS = 60_000;

/** @param {string} name */
export const nameOfTaking = (name) => `${name.toLowerCase().replace(/[^\p{Ll}\p{N}-]+/gu, "-").replace(/^-+|-+$/g, "") || "station"}/claude`;

/** @param {Pick<StationVue, "machine">} station */
export const isOneComputer = ({ machine }) => /^(macOS|Windows)\b/.test(machine);

/** @param {StationVue} station @param {string | null | undefined} locale @returns {Kind} */
export const kindOf = (station, locale) => (station.id === locale ? "ici" : isOneComputer(station) ? "ordinateur" : "box");

export const NOT_ANNOUNCED = "not signed in yet";

/**
 * @param {{ projet: string, stations?: readonly StationVue[], declarees?: readonly { nom: string, distante: boolean
 * }[], locale?: string | null, ici?: boolean, vers?: string, maintenant: number, lu?: number, iciSert?: boolean, hote?:
 * string, redemarre?: string }} lu
 * @returns {Serving[]}
 */
export function servingOf({ projet: project, stations = [], declarees: declaredEntries = [], locale, ici: here = false, vers: to, maintenant: now, iciSert: hereServes, hote: host = THIS_COMPUTER, redemarre: restarts }) {
  /** @type {Serving[]} */
  const servingOnes = [];
  const taken = new Set();
  for (const station of stations) {
    if (taken.has(station.id) || !(station.projets.includes(project) || station.nom === to)) continue;
    const serves = station.projets.includes(project);
    servingOnes.push({ id: station.id, nom: station.nom, ici: station.id === locale, sorte: kindOf(station, locale), etat: serves ? station.etat : "demarre", dit: station.dit, ...(station.moteur === undefined ? {} : { moteur: station.moteur }) });
  }
  const named = (/** @type {string} */ name) => servingOnes.some((servingOne) => servingOne.nom === name || nameOfTaking(servingOne.nom) === name);
  for (const { nom: name, distante: remote } of declaredEntries) {
    if (named(name)) continue;
    servingOnes.push({ id: "", nom: name, ici: here && !remote, sorte: here && !remote ? "ici" : remote ? "ordinateur" : "box", etat: "illisible", dit: NOT_ANNOUNCED });
  }
  if (to !== undefined && !servingOnes.some(({ nom: name }) => name === to)) servingOnes.push({ id: "", nom: to, ici: false, sorte: "ordinateur", etat: "demarre", dit: "" });
  const kept = hereServes === false ? servingOnes.filter((servingOne) => !servingOne.ici) : servingOnes;
  if (hereServes === true && !kept.some((servingOne) => servingOne.ici)) {
    const itsOwnOne = stations.find(({ id }) => id === locale);
    kept.push(
      itsOwnOne === undefined
        ? { id: "", nom: host, ici: true, sorte: "ici", etat: "illisible", dit: NOT_ANNOUNCED }
        : { id: itsOwnOne.id, nom: itsOwnOne.nom, ici: true, sorte: "ici", etat: itsOwnOne.etat, dit: itsOwnOne.dit },
    );
  }
  const relaunched = restarts === undefined ? kept : kept.map((servingOne) => (servingOne.ici && (servingOne.etat === "hors-ligne" || servingOne.etat === "illisible") ? { ...servingOne, etat: /** @type {const} */ ("redemarre"), dit: RESTARTS(restarts) } : servingOne));
  return [...relaunched.filter((servingOne) => servingOne.ici), ...relaunched.filter((servingOne) => !servingOne.ici)];
}

/**
 * @param {{ publie: MoveInProgress | null | undefined, demande?: { de: string, vers: string, depuis: number }, servantes: readonly Serving[], stations?: readonly StationVue[] }} lu
 * @returns {Displacement | null}
 */
export function displacementTracking({ publie: published, demande: request, servantes: servingOnes, stations = [] }) {
  const inLine = (/** @type {string} */ name) => servingOnes.some((servingOne) => servingOne.nom === name && servingOne.etat === "en-ligne") || stations.some((station) => station.nom === name && station.etat === "en-ligne");
  const serves = (/** @type {string} */ name) => servingOnes.some((servingOne) => servingOne.nom === name && servingOne.etat !== "demarre");
  if (published !== null && published !== undefined && published.etape !== "refusee" && published.etape !== "recue") {
    const since = Date.parse(published.demandeLe);
    return { de: published.de, vers: published.vers, depuis: Number.isNaN(since) ? (request?.depuis ?? 0) : since, etape: published.etape, dit: published.dit, deEnLigne: inLine(published.de), versEnLigne: inLine(published.vers) };
  }
  if (request === undefined || (published !== null && published !== undefined)) return null;
  if (serves(request.vers) && !serves(request.de)) return null;
  return { de: request.de, vers: request.vers, depuis: request.depuis, etape: "demandee", dit: "", deEnLigne: inLine(request.de), versEnLigne: inLine(request.vers) };
}

/** @param {Displacement} deplacement */
export const expectedOf = ({ de: of, vers: to, etape: step }) =>
  step === "acceptee" ? `${of} to close its kitchen` : step === "remise" ? `${to} to open the kitchen` : `${to} to take the kitchen over`;

/** @param {Displacement} deplacement @param {number} now */
export function blockageOf({ de: of, vers: to, etape: step, dit: said, deEnLigne: ofInLine, versEnLigne: toInLine, depuis: since }, now) {
  if (said.trim() !== "") return said.trim();
  if (!toInLine) return `${to} is offline: it takes the kitchen over when it is back`;
  if (!ofInLine && step !== "remise") return `${of} is offline: it hands its kitchen over when it is back`;
  return `${step === "acceptee" ? of : to} has not answered for ${durationInClear(now - since)}`;
}

/**
 * @param {{ servantes: readonly Serving[], deplacement: Displacement | null, maintenant: number, fire?: number, eteint?: { dit: string, releve: string } }} lu
 * @returns {Top}
 */
export function topOf({ servantes: servingOnes, deplacement: displacement, maintenant: now, fire, eteint: off }) {
  if (displacement !== null) {
    const blocked = now - displacement.depuis >= ONE_MINUTE_MS ? blockageOf(displacement, now) : null;
    return { etat: "deplacement", vert: false, de: displacement.de, vers: displacement.vers, attend: expectedOf(displacement), depuis: displacement.depuis, bloque: blocked };
  }
  if (off !== undefined) return { etat: "eteint", vert: false, dit: off.dit, releve: off.releve, servi: servingOnes.some(({ etat: state }) => state !== "demarre") };
  const inLine = servingOnes.filter(({ etat: state }) => state === "en-ligne");
  if (inLine.length > 0) return { etat: "cuit", vert: true, stations: inLine.map(({ nom: name }) => name) };
  const relaunch = servingOnes.find(({ etat: state }) => state === "redemarre");
  if (relaunch !== undefined) return { etat: "redemarre", vert: false, station: relaunch.nom, dit: relaunch.dit };
  const absent = servingOnes.find(({ etat: state }) => state !== "demarre");
  if (absent !== undefined) return { etat: "hors-ligne", vert: false, station: absent.nom, ici: absent.ici, sorte: absent.sorte, dit: absent.dit, illisible: absent.etat === "illisible" && !absent.ici };
  return { etat: "personne", vert: false, ...(fire === undefined ? {} : { fire }) };
}

export const AT_REST = "idle, nothing on the rail";
/** @param {readonly string[]} stations */
export const COOKED_BY = (stations) => `Cooked by ${stations.join(", ")} · online`;
/** @param {number} instant */
const hour = (instant) => `${new Date(instant).toISOString().slice(11, 16)} UTC`;
/** @param {string} of @param {string} to @param {string} awaiting @param {number} since */
export const IN_DISPLACEMENT = (of, to, awaiting, since) => `Moving from ${of} to ${to}: waiting for ${awaiting}, since ${hour(since)}`;
/** @param {string} blocked */
export const BLOCKED = (blocked) => `Not done after a minute: ${blocked}`;
/** @param {string} station @param {string} said */
export const OUTSIDE_LINE = (station, said) => `${station} cooks this project, but it is ${said}: nothing cooks`;
/** @param {string} version */
export const RESTARTS = (version) => `restarting: update to ${version}`;
/** @param {string} station @param {string} said */
export const IN_RESTART = (station, said) => `${station} cooks this project, it is ${said}`;
export const NOBODY = "No station cooks this project";
/** @param {string} server */
export const SET_TO_COOK_ON = (server) => `Set to cook on ${server}. Its state has not been read.`;
/** @param {string} server @param {string} project */
export const MAY_STILL_COOK = (server, project) => `${server} may still cook ${project}: it must be removed there before ${THIS_COMPUTER} cooks it.`;
/** @param {string} said */
export const OFF = (said) => `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
/** @param {number} howMany */
export const FIRE_QUEUED = (howMany) => `${howMany} fire ticket${howMany === 1 ? "" : "s"} waiting`;
export const CHOOSE = "Choose who cooks it";
export const TO_HERE = `Move to ${THIS_COMPUTER}`;
export const COOK_HERE = `Cook it on ${THIS_COMPUTER}`;

/** @param {Top} top */
export function sentenceOfTop(top) {
  if (top.etat === "cuit") return COOKED_BY(top.stations);
  if (top.etat === "deplacement") return IN_DISPLACEMENT(top.de, top.vers, top.attend, top.depuis);
  if (top.etat === "eteint") return OFF(top.dit);
  if (top.etat === "hors-ligne" && top.illisible) return SET_TO_COOK_ON(top.station);
  if (top.etat === "hors-ligne") return OUTSIDE_LINE(top.station, top.dit);
  if (top.etat === "redemarre") return IN_RESTART(top.station, top.dit);
  return top.fire === undefined ? NOBODY : `${NOBODY} · ${FIRE_QUEUED(top.fire)}`;
}
