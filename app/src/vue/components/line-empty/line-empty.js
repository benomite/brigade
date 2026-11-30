// @ts-check
// La ligne vide de l'app : quand il n'y a rien à montrer, l'écran le dit en une seule ligne discrète ; peau dans
// `line-empty.css`. `classe` : le crochet que la vue et ses tests gardent pour retrouver la ligne (il ne porte aucune
// règle) ; `balise` : `li` ou `dd` selon la place ; `detail` : au survol. Ce module ne touche pas `document` : il
// reçoit de quoi créer un élément (un faux dans les tests).

import { hover } from "../../bricks.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @param {Fabrique} doc @param {string} text @param {{ classe?: string, balise?: string, detail?: string }} [options] */
export function lineEmpty(doc, text, { classe = "vide", balise = "p", detail = "" } = {}) {
  const created = doc.createElement(balise);
  created.className = classe;
  created.dataset.ligne = "vide";
  if (detail.trim() === "") {
    created.textContent = text;
    return created;
  }
  const sentence = doc.createElement("span");
  sentence.textContent = text;
  created.append(sentence, hover(doc, detail));
  return created;
}
