// @ts-check
import { buttonAction } from "../action-button/action-button.js";
import { lineError } from "../line-error/line-error.js";
import { THIS_COMPUTER } from "../../lexicon/lexicon.js";

/** @typedef {import("../element/element.js").Fabrique} Fabrique */
/** @typedef {{ ici?: true, sansStation?: true, cuisineArretee?: string }} ProjectHere */

export const KITCHEN_STOPPED = "This computer's kitchen is stopped: nothing cooks here";
export const START_IT_AGAIN = "Start it again";
export const STOPPED_ROW = `nothing cooks until ${THIS_COMPUTER}'s kitchen starts again`;

/** @param {ProjectHere} project */
export const stoppedHere = (project) => project.ici === true && (project.sansStation === true || project.cuisineArretee !== undefined);

/**
 * @param {readonly ProjectHere[]} projects
 * @returns {{ why: string } | undefined}
 */
export function kitchenStopped(projects) {
  const stopped = projects.filter(stoppedHere);
  if (stopped.length === 0) return undefined;
  return { why: stopped.find((project) => project.cuisineArretee !== undefined)?.cuisineArretee ?? "" };
}

/**
 * @param {Fabrique} doc
 * @param {{ why: string }} stopped
 * @param {() => void} restart
 */
export function setKitchenStopped(doc, stopped, restart) {
  const root = doc.createElement("div");
  root.className = "cuisine-arretee";
  root.append(lineError(doc, KITCHEN_STOPPED, stopped.why, { classe: "refus", alerte: true }), buttonAction(doc, START_IT_AGAIN, restart, { recommande: true }));
  return root;
}
