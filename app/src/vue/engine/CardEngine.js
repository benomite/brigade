// @ts-check
// Le moteur sur la carte d'une station : une ligne qui dit le moteur qui cuit maintenant — « engine: Claude subscription ».
// Sur le moteur de secours, elle le dit et dit jusqu'à quand le principal revient ; quand le quota est épuisé et qu'aucun
// secours n'est choisi, elle dit que la cuisine attend, et jusqu'à quand. Ce module ne touche pas `document` : il reçoit de
// quoi créer un élément.

import { block } from "../bricks.js";
import { WORDS } from "./engines.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {{ name: string, fallback: boolean, until: number | null }} Shown */

/** @param {number} at */
export function timeOf(at) {
  const date = new Date(at);
  const hour = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  const today = new Date();
  return date.toDateString() === today.toDateString() ? hour : `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${hour}`;
}

/** @param {Fabrique} doc @param {Shown | undefined} shown @returns {any[]} */
export function linesOfEngine(doc, shown) {
  if (shown === undefined) return [];
  const line = doc.createElement("p");
  line.className = "moteur-de-la-carte";
  line.append(block(doc, "span", `${WORDS.moteur}: `), block(doc, "strong", shown.name));
  if (shown.fallback) {
    line.className += " moteur-en-secours";
    line.append(block(doc, "span", shown.until === null ? ` (${WORDS.secours})` : ` (${WORDS.secours}, the main engine is back at ${timeOf(shown.until)})`));
  } else if (shown.until !== null) {
    line.className += " moteur-en-attente";
    line.append(block(doc, "span", ` (${WORDS.attente}, waiting until ${timeOf(shown.until)})`));
  }
  return [line];
}
