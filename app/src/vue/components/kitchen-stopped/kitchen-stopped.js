// @ts-check
// This computer's kitchen, stopped: a project it cooks (`ici`) carries `sansStation` while no station runs, and `cuisineArretee` once
// the app gave up starting it again (bar.ts). The home and the demo say it in one line, its cause on hover, with the button that
// starts it again — never "idle". This module does not touch `document`: it gets a factory (bricks.js), the tests a fake.
import { buttonAction } from "../../bricks.js";
import { lineError } from "../line-error/line-error.js";
import { THIS_COMPUTER } from "../../lexicon.js";

/** @typedef {import("../../bricks.js").Fabrique} Fabrique */
/** @typedef {{ ici?: true, sansStation?: true, cuisineArretee?: string }} ProjectHere */

export const KITCHEN_STOPPED = "This computer's kitchen is stopped: nothing cooks here";
export const START_IT_AGAIN = "Start it again";
// The state of a project's row on the home while the kitchen that cooks it is stopped (home/projects/projects.js).
export const STOPPED_ROW = `nothing cooks until ${THIS_COMPUTER}'s kitchen starts again`;

/** @param {ProjectHere} project */
export const stoppedHere = (project) => project.ici === true && (project.sansStation === true || project.cuisineArretee !== undefined);

// Why the kitchen is stopped, for the hover: the line of the app that gave up, or none while it still tries. `undefined`: it runs.
/** @param {readonly ProjectHere[]} projects @returns {{ why: string } | undefined} */
export function kitchenStopped(projects) {
  const stopped = projects.filter(stoppedHere);
  if (stopped.length === 0) return undefined;
  return { why: stopped.find((project) => project.cuisineArretee !== undefined)?.cuisineArretee ?? "" };
}

/** @param {Fabrique} doc @param {{ why: string }} stopped @param {() => void} restart */
export function setKitchenStopped(doc, stopped, restart) {
  const root = doc.createElement("div");
  root.className = "cuisine-arretee";
  root.append(lineError(doc, KITCHEN_STOPPED, stopped.why, { classe: "refus", alerte: true }), buttonAction(doc, START_IT_AGAIN, restart, { recommande: true }));
  return root;
}
