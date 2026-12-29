// @ts-check

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @param {Fabrique} doc @param {string} tag @param {string} [text] @param {string} [className] */
export function created(doc, tag, text, className) {
  const made = doc.createElement(tag);
  if (text !== undefined) made.textContent = text;
  if (className !== undefined) made.className = className;
  return made;
}
