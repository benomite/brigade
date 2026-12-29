// @ts-check

import { created } from "../components/element/element.js";
import { WORDS } from "./engines.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ name: string, fallback: boolean, until: number | null, lacks?: string, fallbackLacks?: string }} Shown */

/** @param {number} at */
function timeOf(at) {
  const date = new Date(at);
  const hour = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return date.toDateString() === new Date().toDateString() ? hour : `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${hour}`;
}

/**
 * @param {Fabrique} doc
 * @param {Shown | undefined} shown
 * @returns {any[]}
 */
export function linesOfEngine(doc, shown) {
  if (shown === undefined) return [];
  const line = doc.createElement("p");
  line.className = "moteur-de-la-carte";
  line.append(created(doc, "span", `${WORDS.moteur}: `), created(doc, "strong", shown.name));
  const say = (/** @type {string} */ kind, /** @type {string} */ text) => (line.className += ` moteur-en-${kind}`) && line.append(created(doc, "span", ` (${text})`));
  if (shown.lacks !== undefined) say("refus", `${WORDS.refus}: ${shown.lacks}`);
  else if (shown.fallback) say("secours", shown.until === null ? WORDS.secours : `${WORDS.secours}, the main engine is back at ${timeOf(shown.until)}`);
  else if (shown.until !== null) say("attente", `${WORDS.attente}, waiting until ${timeOf(shown.until)}`);
  if (shown.fallbackLacks !== undefined) say("secours-inutilisable", `${WORDS.secours} unusable here: ${shown.fallbackLacks}`);
  return [line];
}
