// @ts-check

import { button } from "../button/button.js";
import { lineError } from "../line-error/line-error.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */

export const ASK = "ask the second";
export const REQUEST_IN_ROUTE = "asking the second…";

/**
 * @param {Fabrique} doc
 * @param {number} ticket
 * @param {{ envoi: true } | { parti: string } | { refus: string } | undefined} second
 * @param {() => void} ask
 * @param {string} [wording] le mot du bouton — celui de la carte de TODO par défaut ; une carte refusée dit « Ask the second »
 */
export function rowOfSecond(doc, ticket, second, ask, wording = ASK) {
  const row = doc.createElement("p");
  row.className = "secondaire";
  const click = button(doc, wording, undefined, { sorte: "secondaire" });
  click.className = "demander";
  click.dataset.geste = "demande-second";
  click.title = `open the second with this card handed over: #${ticket}, its question and what its issue says — nothing is sent, you press Enter`;
  click.disabled = second !== undefined && "envoi" in second;
  click.addEventListener("click", () => ask());
  row.append(click);
  if (second !== undefined) {
    if ("refus" in second) row.append(lineError(doc, second.refus, "", { classe: "refus", balise: "span" }));
    else {
      const saidOne = doc.createElement("span");
      saidOne.textContent = "envoi" in second ? REQUEST_IN_ROUTE : second.parti;
      saidOne.className = "dite";
      row.append(saidOne);
    }
  }
  return row;
}
