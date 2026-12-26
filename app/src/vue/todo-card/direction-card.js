// @ts-check
// The long-term question of a project whose kitchen has no work (board/direction-card.ts): one TODO card, with no ticket. Its only
// gesture is « ask the second », which writes the question in the second without Enter. This module does not touch `document`.

import { button } from "../components/button/button.js";
import { lineError } from "../components/line-error/line-error.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */

export const ASK_DIRECTION = "ask the second";

/**
 * @param {Fabrique} doc
 * @param {{ question: string, derniere: string | null }} asked
 * @param {{ ask: () => void, said?: { envoi: true } | { parti: string } | { refus: string } }} gestures
 */
export function setTheDirectionCard(doc, { question }, { ask, said }) {
  const card = doc.createElement("div");
  card.className = "avis-du-todo carte-de-direction";
  card.dataset.carte = "direction";
  const text = doc.createElement("p");
  text.className = "question";
  text.textContent = question;
  const click = button(doc, ASK_DIRECTION, () => ask(), { sorte: "recommande" });
  click.dataset.geste = "demande-second";
  click.disabled = said !== undefined && "envoi" in said;
  card.append(text, click);
  if (said !== undefined && "refus" in said) card.append(lineError(doc, said.refus, "", { classe: "refus", balise: "span" }));
  else if (said !== undefined) {
    const line = doc.createElement("span");
    line.className = "dite";
    line.textContent = "envoi" in said ? "asking the second…" : said.parti;
    card.append(line);
  }
  return card;
}
