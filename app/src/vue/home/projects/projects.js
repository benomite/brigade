// @ts-check

import { buttonAction } from "../../components/action-button/action-button.js";
import { ADD_ONE_PROJECT } from "../../lexicon/lexicon.js";
import { nameOf } from "../home.js";

const RAIL_BLOCKED = /^\d+ tickets? no manager takes, for /;

/** @typedef {import("../../components/element/element.js").Fabrique} Fabrique */
/** @typedef {"cooking" | "waiting" | "parked" | "held" | "stuck" | "paused" | "idle" | "breaker" | "stopped"} StateOfProject */
/** @typedef {{ nom: string, etat: StateOfProject, stations: string[], maintenant: string, attend?: number, survol?: string, pasLues?: boolean, nonLu?: string, servis?: number, couleur?: string, puces?: import("../../add-project/services.js").Chip[] }} ProjectOfBlock */
/** @typedef {{ ouvrir(name: string): void, ajouter(): void, pastille?(said: string, your: string): any }} ActionsOfBlock */

/** @type {Record<StateOfProject, { dit: string, ton: string }>} */
export const STATES = {
  cooking: { dit: "cooking", ton: "vert" },
  waiting: { dit: "waiting for the chef", ton: "jaune" },
  parked: { dit: "parked", ton: "jaune" },
  held: { dit: "held", ton: "rouge" },
  stuck: { dit: "stuck", ton: "rouge" },
  paused: { dit: "paused", ton: "bleu" },
  idle: { dit: "idle", ton: "gris" },
  breaker: { dit: "held: breaker open", ton: "rouge" },
  stopped: { dit: "kitchen stopped", ton: "rouge" },
};
const BREAKER_OPEN = /^breaker open$/;
const PARKED = /\bthe kitchen stopped on \d+ tickets?\b/;
const SEPARATOR = " · ";
const parties = (/** @type {string} */ said) => said.split(SEPARATOR);
/**
 * @param {{ ton: string, dit: string }} ligne
 * @returns {StateOfProject}
 */
export function stateOfTheLine({ ton: your, dit: said }) {
  if (your === "rouge") return parties(said).some((part) => BREAKER_OPEN.test(part)) ? "breaker" : RAIL_BLOCKED.test(said) ? "stuck" : "held";
  if (your === "jaune") return !/\bawaits? you\b/.test(said) && PARKED.test(said) ? "parked" : "waiting";
  if (your === "bleu") return "paused";
  return your === "vert" && !/^nothing cooking/.test(said) && /cooking|at work|at the pass/.test(said) ? "cooking" : "idle";
}
/** @param {{ ton: string, dit: string }} line */
export function nowOfTheLine(line) {
  if (stateOfTheLine(line) !== "breaker") return line.dit;
  const remains = parties(line.dit).filter((part) => !BREAKER_OPEN.test(part) && !RAIL_BLOCKED.test(part));
  return remains.length === 0 ? "no cook goes any more" : remains.join(SEPARATOR);
}
export const WITHOUT_STATION = "no station";
export const NOT_READ = "stations not read yet";
export const ADD = ADD_ONE_PROJECT;
const AWAITING = "awaiting you";

/**
 * @param {Fabrique} doc
 * @param {ProjectOfBlock} project
 * @param {ActionsOfBlock} actions
 */
function line(doc, project, actions) {
  const { dit: said, ton: your } = STATES[project.etat];
  const stations = project.stations.length === 0 ? (project.pasLues === true ? NOT_READ : WITHOUT_STATION) : project.stations.join(", ");
  const root = doc.createElement("button");
  root.type = "button";
  root.className = "ligne";
  root.ariaLabel = `${project.nom} — ${said} — ${stations}`;
  if (project.survol !== undefined) root.title = project.survol;
  const pill = actions.pastille?.(said, your) ?? doc.createElement("span");
  if (actions.pastille === undefined) {
    pill.className = "pastille";
    pill.dataset.ton = your;
    pill.title = said;
  }
  root.dataset.actif = String(project.etat !== "idle" || project.nonLu !== undefined);
  const name = doc.createElement("strong");
  name.append(nameOf(doc, project.nom, project.couleur));
  const state = doc.createElement("span");
  state.className = "etat";
  state.textContent = said;
  const now = doc.createElement("span");
  now.className = "maintenant";
  now.textContent = project.nonLu === undefined ? project.maintenant : `▲ ${project.nonLu}`;
  if (project.nonLu !== undefined) now.dataset.jaune = "";
  const suite = doc.createElement("span");
  suite.className = "ouvrir";
  suite.ariaHidden = "true";
  suite.textContent = "›";
  root.append(pill, name, ...(project.puces ?? []).map((chip) => Object.assign(doc.createElement("span"), { className: "puce", textContent: chip.text, title: chip.hover })), state, now);
  if (project.attend !== undefined && project.attend > 0) {
    const awaiting = doc.createElement("span");
    awaiting.className = "attend";
    awaiting.textContent = `${project.attend} ${AWAITING}`;
    root.append(awaiting);
  }
  if (project.servis !== undefined) root.append(Object.assign(doc.createElement("span"), { className: "servis", textContent: `${project.servis} served in 24 h` }));
  root.append(suite);
  root.addEventListener("click", () => actions.ouvrir(project.nom));
  return root;
}

/**
 * @param {Fabrique} doc
 * @param {ProjectOfBlock[]} projects
 * @param {ActionsOfBlock} actions
 */
export const linesOfProjects = (doc, projects, actions) => projects.map((project) => line(doc, project, actions));

/**
 * @param {Fabrique} doc
 * @param {ActionsOfBlock} actions
 * @param {boolean} no
 */
export const buttonOfAddition = (doc, actions, no) => buttonAction(doc, ADD, () => actions.ajouter(), { recommande: no });
