// @ts-check

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {string} tag
 * @param {string} [text]
 * @param {string} [className]
 */
export function created(doc, tag, text, className) {
  const made = doc.createElement(tag);
  if (text !== undefined) made.textContent = text;
  if (className !== undefined) made.className = className;
  return made;
}

/**
 * @param {Fabrique} doc
 * @param {string} text
 * @param {() => void} gesture
 */
export function clickable(doc, text, gesture) {
  const made = created(doc, "button", text);
  made.addEventListener("click", gesture);
  return made;
}

/**
 * @param {Fabrique} doc
 * @param {string} text
 * @param {() => void} gesture
 * @param {boolean} selected
 */
export function tab(doc, text, gesture, selected) {
  return Object.assign(clickable(doc, text, gesture), { role: "tab", ariaSelected: String(selected) });
}

/**
 * @param {Fabrique} doc
 * @param {string} sign
 * @param {string} name
 * @param {() => void} gesture
 */
export function icon(doc, sign, name, gesture) {
  const made = clickable(doc, sign, gesture);
  made.title = name;
  made.ariaLabel = name;
  return made;
}
