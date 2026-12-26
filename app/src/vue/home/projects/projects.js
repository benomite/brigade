// @ts-check
// Le bloc « Projects » de l'accueil : une ligne par projet, qui dit d'un coup d'œil où il en
// est — il cuit, il attend le chef, il est retenu, il est au repos — et les stations qui le cuisinent ; tout un clic
// l'ouvre. Sous la liste, « Add a project » lance le parcours d'ajout unique (parcours-projet/) : ce
// bloc ne le refait pas, il appelle son point d'entrée (`ajouter`).
// Ce module ne touche pas `document` : la vue lui donne une fabrique (bricks.js), les tests un faux.

import { buttonAction } from "../../bricks.js";
import { ADD_ONE_PROJECT } from "../../lexicon.js";
import { nameOf } from "../home.js";

// La ligne d'un projet au rail bloqué (rail-blocked/rail-blocked.ts, `ditALAccueil`).
export const RAIL_BLOCKED = /^\d+ tickets? no manager takes, for /;

/** @typedef {import("../../bricks.js").Fabrique} Fabrique */
/** @typedef {"cooking" | "waiting" | "parked" | "held" | "stuck" | "paused" | "idle" | "breaker" | "stopped"} StateOfProject */
// `maintenant` : ce qui s'y passe, en une phrase (home.ts) ; `attend` : combien de décisions attendent le chef, absent quand aucune.
// `nonLu` : the yellow sentence of a project that could not be read, which never looks quiet; `servis` : its tickets served in
// 24 hours, only when it was read; `couleur` : its color, a square beside its name.
// `puces` : where the project's tickets and code live (projects/services.js) — one chip when one service holds both, two when they are mixed. Only a project with a GitLab service has them.
/** @typedef {{ nom: string, etat: StateOfProject, stations: string[], maintenant: string, attend?: number, survol?: string, pasLues?: boolean, nonLu?: string, servis?: number, couleur?: string, puces?: import("../../addition-project/services.js").Chip[] }} ProjectOfBlock */
/** @typedef {{ ouvrir(name: string): void, ajouter(): void, pastille?(said: string, your: string): any }} ActionsOfBlock */

// Les quatre états, dans les mots de l'app, avec le ton de leur pastille (vue.css) : le chef attendu est jaune, un
// projet retenu rouge, celui qui cuit vert, celui au repos gris.
/** @type {Record<StateOfProject, { dit: string, ton: string }>} */
export const STATES = {
  cooking: { dit: "cooking", ton: "vert" },
  waiting: { dit: "waiting for the chef", ton: "jaune" },
  // Un ticket parqué pour un autre que le chef (home.ts, `parkedOthers`) : la cuisine s'est arrêtée dessus, le projet n'est pas au repos.
  parked: { dit: "parked", ton: "jaune" },
  held: { dit: "held", ton: "rouge" },
  // Le rail bloqué (rail-bloque/) : des tickets qu'aucun manager ne prend.
  stuck: { dit: "stuck", ton: "rouge" },
  // La pause de quota GitHub du compte (pause-quota/) : rien n'y est en panne, il reprend seul.
  paused: { dit: "paused", ton: "bleu" },
  idle: { dit: "idle", ton: "gris" },
  // La cuisine retenue par son disjoncteur : sa cause (home.ts, `causes`) devient l'état, en place de « stuck » si le
  // rail est bloqué.
  breaker: { dit: "held: breaker open", ton: "rouge" },
  // La cuisine de cet ordinateur, qui le cuit, est arrêtée (components/kitchen-stopped/) : jamais « idle ».
  stopped: { dit: "kitchen stopped", ton: "rouge" },
};
const BREAKER_OPEN = /^breaker open$/;
const PARKED = /\bthe kitchen stopped on \d+ tickets?\b/;
// Les parties de la ligne, telles que l'accueil les joint (home.ts, `ligneDeProjet`).
const SEPARATOR = " · ";
const parties = (/** @type {string} */ said) => said.split(SEPARATOR);
// L'état d'un projet, d'après la ligne que l'accueil en dit (home.ts) : rouge, il est retenu ; jaune, il attend le chef ;
// vert, il cuit s'il a des cooks ou des tickets à la pass, sinon il est au repos ; gris, rien n'y est lu — au repos.
/** @param {{ ton: string, dit: string }} ligne @returns {StateOfProject} */
export function stateOfTheLine({ ton: your, dit: said }) {
  if (your === "rouge") return parties(said).some((part) => BREAKER_OPEN.test(part)) ? "breaker" : RAIL_BLOCKED.test(said) ? "stuck" : "held";
  if (your === "jaune") return !/\bawaits? you\b/.test(said) && PARKED.test(said) ? "parked" : "waiting";
  if (your === "bleu") return "paused";
  return your === "vert" && !/^nothing cooking/.test(said) && /cooking|at work|at the pass/.test(said) ? "cooking" : "idle";
}
// Ce que la ligne d'un projet retenu par son disjoncteur dit en plus de son état : ni le disjoncteur, déjà l'état, ni le rail
// bloqué, qu'il explique — aucun manager ne prend rien tant que le disjoncteur est ouvert.
/** @param {{ ton: string, dit: string }} line */
export function nowOfTheLine(line) {
  if (stateOfTheLine(line) !== "breaker") return line.dit;
  const remains = parties(line.dit).filter((part) => !BREAKER_OPEN.test(part) && !RAIL_BLOCKED.test(part));
  return remains.length === 0 ? "no cook goes any more" : remains.join(SEPARATOR);
}
export const WITHOUT_STATION = "no station";
// Les stations ne sont pas lues : ce n'est pas que le projet n'en a aucune.
export const NOT_READ = "stations not read yet";
export const ADD = ADD_ONE_PROJECT;
export const AWAITING = "awaiting you";

// Les stations se lisent dans le nom accessible de la ligne. Un seul bouton, donc un seul clic.
/** @param {Fabrique} doc @param {ProjectOfBlock} project @param {ActionsOfBlock} actions */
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
  // An active row is 52px, a quiet one 38px: held, stuck, paused or not read is never quiet.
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
    // The count says what it counts, never a bare number.
    awaiting.textContent = `${project.attend} ${AWAITING}`;
    root.append(awaiting);
  }
  if (project.servis !== undefined) root.append(Object.assign(doc.createElement("span"), { className: "servis", textContent: `${project.servis} served in 24 h` }));
  root.append(suite);
  root.addEventListener("click", () => actions.ouvrir(project.nom));
  return root;
}

/** @param {Fabrique} doc @param {ProjectOfBlock[]} projects @param {ActionsOfBlock} actions */
export const linesOfProjects = (doc, projects, actions) => projects.map((project) => line(doc, project, actions));

/** @param {Fabrique} doc @param {ActionsOfBlock} actions @param {boolean} no */
export const buttonOfAddition = (doc, actions, no) => buttonAction(doc, ADD, () => actions.ajouter(), { recommande: no });
