// @ts-check

import { hover } from "../hover/hover.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {string} text
 * @param {{ classe?: string, balise?: string, detail?: string }} [options]
 */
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
