// @ts-check

import { hover } from "../hover/hover.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {string | any} line
 * @param {string} [detail]
 * @param {{ classe?: string, balise?: string, alerte?: boolean }} [options]
 */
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
