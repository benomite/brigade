// @ts-check

import { buttonAction } from "../components/action-button/action-button.js";
import { AT_RETURN } from "../choice-station/choice-station.js";
import { setTheChoice } from "../stations-tab/choice.js";
import { refusalSays } from "../projects-served/projects-served.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../stations-tab/choice.js").Choice} Choice */
/**
 * @typedef {{ etape: "a-juger" }
 *   | { etape: "question" }
 *   | { etape: "enCours", cle: string }
 *   | { etape: "refus", ligne: string, detail: string }
 *   | { etape: "servi", nom: string, ici: boolean, absente: boolean }} State
 */
/** @typedef {{ choisir(choice: Choice): void, ecarter(): void, fermer(): void }} Actions */

export const QUESTION = (/** @type {string} */ repository) => `Which station serves ${repository}?`;
export const NOBODY = (/** @type {string} */ repository) => `${repository} is set up for Brigade, but no station serves it: its fire tickets wait on the rail until one does.`;
export const LATER = "not now";
export const CLOSE = "close";
export const SERVED_HERE = (/** @type {string} */ repository) => `This computer serves ${repository}: its station takes its fire tickets at its next turn, within two minutes.`;
export const SERVED_BY = (/** @type {string} */ name, /** @type {string} */ repository) => `${repository} is chosen for ${name}: it serves it once it has read the choice.`;

const NOT_READY = new Set(["manque", "en-route", "refus"]);

/** @param {{ rendre: (project: string) => void }} options */
export function holdTheRequestsOfStation({ rendre: render }) {
  /** @type {Map<string, State>} */
  const heldEntries = new Map();
  /** @type {Set<string>} */
  const notReady = new Set();
  /** @type {Set<string>} */
  const ecartes = new Set();
  /** @param {string} project @param {State | undefined} state */
  const set = (project, state) => {
    if (state === undefined) heldEntries.delete(project);
    else heldEntries.set(project, state);
    render(project);
  };
  return {
    /** @param {string} project @returns {State | undefined} */
    de: (project) => heldEntries.get(project),
    /** @param {string} project @param {string} step */
    preparation(project, step) {
      if (NOT_READY.has(step)) notReady.add(project);
      if (step !== "prepare" || !notReady.has(project)) return;
      notReady.delete(project);
      if (!ecartes.has(project) && heldEntries.get(project) === undefined) set(project, { etape: "a-juger" });
    },
    /** @param {string} project @param {boolean} served */
    juger(project, served) {
      if (heldEntries.get(project)?.etape !== "a-juger") return;
      set(project, served ? undefined : { etape: "question" });
    },
    /** @param {string} project @param {string} key */
    choisir(project, key) {
      const before = heldEntries.get(project)?.etape;
      if (before === "question" || before === "refus") set(project, { etape: "enCours", cle: key });
    },
    /** @param {string} project @param {"ajoutee" | { ligne: string, detail: string } | string | object} rendered @param {{ nom: string, ici: boolean, absente: boolean }} chosenOne */
    choisi(project, rendered, chosenOne) {
      if (heldEntries.get(project)?.etape !== "enCours") return;
      if (rendered === "ajoutee") return set(project, { etape: "servi", ...chosenOne });
      const refusal = typeof rendered === "object" && rendered !== null && "ligne" in rendered ? /** @type {{ ligne: string, detail?: string }} */ (rendered) : { ligne: String(rendered), detail: "" };
      set(project, { etape: "refus", ligne: refusal.ligne, detail: refusal.detail ?? "" });
    },
    /** @param {string} project */
    ecarter(project) {
      ecartes.add(project);
      set(project, undefined);
    },
    /** @param {string} project */
    fermer(project) {
      if (heldEntries.has(project)) set(project, undefined);
    },
  };
}

/** @param {Fabrique} doc @param {string} balise @param {string} classe @param {string} [text] */
function created(doc, balise, classe, text) {
  const element = doc.createElement(balise);
  if (classe !== "") element.className = classe;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** @param {Fabrique} doc @param {any[]} buttons */
function actions(doc, buttons) {
  const row = created(doc, "div", "gestes");
  row.append(...buttons);
  return row;
}

/** @param {Fabrique} doc @param {{ depot: string, etat: Exclude<State, { etape: "a-juger" }>, choix: readonly Choice[] }} donnees @param {Actions} action */
export function setTheRequestOfStation(doc, { depot: repository, etat: state, choix: choice }, action) {
  const root = created(doc, "section", "installation-projet carte");
  root.ariaLabel = QUESTION(repository);
  root.dataset.etape = state.etape;
  if (state.etape === "servi") {
    const said = state.absente ? AT_RETURN(state.nom, repository) : state.ici ? SERVED_HERE(repository) : SERVED_BY(state.nom, repository);
    root.append(created(doc, "p", "phrase", said), actions(doc, [buttonAction(doc, CLOSE, action.fermer)]));
    return root;
  }
  const inProgress = state.etape === "enCours" ? state.cle : undefined;
  const refusal = state.etape === "refus" ? { ligne: state.ligne, detail: state.detail } : undefined;
  const later = buttonAction(doc, LATER, action.ecarter, { sorte: "discret" });
  const button = later.children?.[0];
  if (button !== undefined) button.disabled = inProgress !== undefined;
  const [list, ...below] = setTheChoice(doc, { choix: choice, ...(inProgress === undefined ? {} : { enCours: inProgress }), ...(refusal === undefined ? {} : { refus: refusal }) }, action.choisir);
  root.append(created(doc, "h2", "attendu", QUESTION(repository)), created(doc, "p", "phrase", NOBODY(repository)), actions(doc, [list, later]), ...below);
  return root;
}

export const UNREACHABLE = (/** @type {string} */ name) => `${name} could not be given the project.`;

/** @param {string} name @param {() => Promise<{ refus: string, detail?: string } | object>} write @returns {Promise<"ajoutee" | { ligne: string, detail: string }>} */
export async function addTheStation(name, write) {
  try {
    const readOne = await write();
    if (!("refus" in readOne)) return "ajoutee";
    const said = refusalSays(readOne.refus.replace(/^not saved: /, ""));
    return "detail" in readOne && readOne.detail !== undefined ? { ...said, detail: [said.detail, readOne.detail].filter((end) => end !== "").join(" — ") } : said;
  } catch (error) {
    return { ligne: UNREACHABLE(name), detail: error instanceof Error ? error.message : String(error) };
  }
}
