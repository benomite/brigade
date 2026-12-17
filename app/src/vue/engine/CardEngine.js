// @ts-check
// Le moteur sur la carte d'une station : « engine: Claude subscription » ; sur le secours, jusqu'à quand le principal revient ;
// quota épuisé sans secours, jusqu'à quand la cuisine attend. Ce module ne touche pas `document`.

import { block } from "../bricks.js";
import { WORDS } from "./engines.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {{ name: string, fallback: boolean, until: number | null, lacks?: string, fallbackLacks?: string }} Shown */

/** @param {number} at */
export function timeOf(at) {
  const date = new Date(at);
  const hour = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return date.toDateString() === new Date().toDateString() ? hour : `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${hour}`;
}

/** @param {Fabrique} doc @param {Shown | undefined} shown @returns {any[]} */
export function linesOfEngine(doc, shown) {
  if (shown === undefined) return [];
  const line = doc.createElement("p");
  line.className = "moteur-de-la-carte";
  line.append(block(doc, "span", `${WORDS.moteur}: `), block(doc, "strong", shown.name));
  const say = (/** @type {string} */ kind, /** @type {string} */ text) => (line.className += ` moteur-en-${kind}`) && line.append(block(doc, "span", ` (${text})`));
  // A chosen engine whose safeguards this computer cannot supply: nothing cooks, and the card says so rather than « engine: Codex ».
  if (shown.lacks !== undefined) say("refus", `${WORDS.refus}: ${shown.lacks}`);
  else if (shown.fallback) say("secours", shown.until === null ? WORDS.secours : `${WORDS.secours}, the main engine is back at ${timeOf(shown.until)}`);
  else if (shown.until !== null) say("attente", `${WORDS.attente}, waiting until ${timeOf(shown.until)}`);
  // The fallback cannot be used here, though the engine that cooks is fine: said apart from « nothing cooks ».
  if (shown.fallbackLacks !== undefined) say("secours-inutilisable", `${WORDS.secours} unusable here: ${shown.fallbackLacks}`);
  return [line];
}
