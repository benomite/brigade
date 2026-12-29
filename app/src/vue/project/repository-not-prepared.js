// @ts-check

import { buttonAction } from "../components/action-button/action-button.js";
import { hover } from "../components/hover/hover.js";
import { created } from "../components/element/element.js";
import { lineError } from "../components/line-error/line-error.js";
import { RETRY } from "../lexicon/lexicon.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ ready: boolean, missingBindings: string[], missingLabels: string[] }} Preparation */

/** @typedef {"page" | "todo"} Place */

/**
 * @typedef {{ etape: "inconnu" }
 *   | { etape: "prepare" }
 *   | { etape: "manque", verif: Preparation }
 *   | { etape: "en-route", verif: Preparation }
 *   | { etape: "refus", verif: Preparation, dit: string }} State
 */

/** @type {State} */
export const UNKNOWN = { etape: "inconnu" };

export const PREPARE = "Set up for Brigade";
export { RETRY };
export const IN_ROUTE = "setting the project up…";
export const TITLE = "this project is not set up for Brigade";

/** @param {number} n @param {string} word */
const account = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** @param {Preparation} check @returns {State} */
export function afterTheRead(check) {
  return check.ready ? { etape: "prepare" } : { etape: "manque", verif: check };
}

/** @param {Preparation} verif */
export function sentenceOfMissing({ missingBindings, missingLabels }) {
  const parts = [
    ...(missingBindings.length > 0 ? [account(missingBindings.length, "binding")] : []),
    ...(missingLabels.length > 0 ? [account(missingLabels.length, "label")] : []),
  ];
  return `Not set up for Brigade: ${parts.length === 0 ? "its setup is incomplete" : `${parts.join(" and ")} missing`}.`;
}

/** @param {Preparation} verif */
export const detailOfMissing = ({ missingBindings, missingLabels }) =>
  [...(missingBindings.length > 0 ? [`bindings: ${missingBindings.join(", ")}`] : []), ...(missingLabels.length > 0 ? [`labels: ${missingLabels.join(", ")}`] : [])].join(" — ");

/** @param {unknown} error */
export function sentenceOfRefusal(error) {
  const raw = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  const sentence = raw.split(/\r?\n/)[0] ?? "";
  return sentence === "" ? "The setup failed." : sentence;
}

/** @param {Fabrique} doc @param {Place} place @param {State} state @param {() => void} prepare @returns {any | undefined} */
export function setOpinionOfRepository(doc, place, state, prepare) {
  if (state.etape === "inconnu" || state.etape === "prepare") return undefined;
  const root = created(doc, "div");
  root.className = "avis-depot";
  root.ariaLabel = TITLE;
  root.dataset.lieu = place;
  root.dataset.etape = state.etape;
  const head = created(doc, "p");
  head.className = "dit";
  head.append(created(doc, "strong", sentenceOfMissing(state.verif)));
  const detail = detailOfMissing(state.verif);
  if (detail !== "") head.append(hover(doc, detail));
  const control = created(doc, "div");
  control.className = "controle";
  const group = buttonAction(doc, state.etape === "refus" ? RETRY : PREPARE, prepare, { recommande: true });
  const button = group.children?.[0];
  if (button !== undefined) {
    button.dataset.geste = "preparer-le-depot";
    button.disabled = state.etape === "en-route";
  }
  control.append(group);
  if (state.etape === "en-route") {
    const part = created(doc, "span", IN_ROUTE);
    part.className = "en-route";
    control.append(part);
  }
  if (state.etape === "refus") {
    control.append(lineError(doc, state.dit, "", { classe: "refus", balise: "span", alerte: true }));
  }
  root.append(head, control);
  return root;
}
