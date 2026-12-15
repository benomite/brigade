// @ts-check
// Le moteur sur la carte d'une station : une ligne qui dit le moteur sur lequel ses cooks tournent — « engine: Claude
// subscription ». Il vient du réglage de la station de cet ordinateur ; rien de lu : la carte ne dit aucun moteur. Ce
// module ne touche pas `document` : il reçoit de quoi créer un élément.

import { block } from "../bricks.js";
import { WORDS, nameOf } from "./engines.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */

/** @param {Fabrique} doc @param {string | undefined} chosen @returns {any[]} */
export function linesOfEngine(doc, chosen) {
  if (chosen === undefined) return [];
  const line = doc.createElement("p");
  line.className = "moteur-de-la-carte";
  line.append(block(doc, "span", `${WORDS.moteur}: `), block(doc, "strong", nameOf(chosen)));
  return [line];
}
