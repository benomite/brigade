// @ts-check

import { priceSays } from "../action-button/action-button.js";
import { hover } from "../hover/hover.js";
import { button } from "../button/button.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {{ titre: string, prix?: number | string | null, phrase?: string, aide?: string, oui?: string, non: string, choix?: { libelle: string, dit: string, partir: () => void }[], aCote?: boolean }} confirmation
 * @param {{ oui?: () => void, non: () => void }} actions
 */
export function confirmationOfAction(doc, { titre: title, prix: price, phrase: sentence, aide: help = "", oui: yes, non: not, choix: choice, aCote: aSide = false }, actions) {
  const root = doc.createElement("section");
  root.className = "confirmation";
  root.ariaLabel = title;
  const header = doc.createElement("p");
  header.className = "titre";
  header.textContent = title;
  root.append(header);
  const cost = sentence ?? priceSays(price);
  if (cost !== "") {
    const line = doc.createElement("p");
    line.className = "prix";
    line.textContent = cost.replace(/\s*\n\s*/g, " ");
    if (help !== "") line.append(hover(doc, help));
    root.append(line);
  }
  if (choice === undefined) {
    root.append(button(doc, yes ?? "", actions.oui ?? (() => {}), { sorte: "recommande" }), button(doc, not, actions.non, { sorte: "discret" }));
    return root;
  }
  /**
   * @param {any} answer
   * @param {string} said
   */
  const row = (answer, said) => {
    const line = doc.createElement("p");
    line.className = "gestes";
    if (aSide) {
      const engaged = doc.createElement("span");
      engaged.textContent = said;
      line.append(answer, engaged);
    } else {
      answer.title = said;
      line.append(answer);
    }
    return line;
  };
  for (const { libelle: wording, dit: said, partir: leave } of choice) {
    const answer = button(doc, wording, leave, { sorte: "recommande" });
    answer.dataset.oui = "";
    root.append(row(answer, said));
  }
  root.append(row(button(doc, not, actions.non, { sorte: "discret" }), "nothing goes"));
  return root;
}
