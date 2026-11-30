// @ts-check
// La ligne d'erreur de l'app : un échec se dit en une seule ligne (« historique indisponible »), jamais le détail, qui
// est au survol. Peau : `line-error.css`. `ligne` : la phrase, ou un élément déjà posé. `classe` : le crochet que la
// vue et ses tests gardent (il ne porte aucune règle) ; `alerte` : lue d'office aux lecteurs d'écran. Ce module ne
// touche pas `document` : il reçoit de quoi créer un élément (un faux dans les tests).

import { hover } from "../../bricks.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @param {Fabrique} doc @param {string | any} line @param {string} [detail] @param {{ classe?: string, balise?: string, alerte?: boolean }} [options] */
export function lineError(doc, line, detail = "", { classe = "indisponible", balise = "p", alerte: alert = false } = {}) {
  const created = doc.createElement(balise);
  created.className = classe;
  created.dataset.ligne = "erreur";
  if (alert) created.role = "alert";
  if (typeof line !== "string") created.append(line);
  else if (line !== "") {
    const text = doc.createElement("span");
    text.textContent = line;
    text.title = line;
    created.append(text);
  }
  if (detail.trim() !== "") created.append(hover(doc, detail));
  return created;
}
