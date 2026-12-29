// @ts-check

/** @typedef {"queued" | "taken" | "pass" | "awaiting" | "waiting" | "served"} State */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @type {readonly State[]} */
export const STATES = ["queued", "taken", "pass", "awaiting", "waiting", "served"];

/** @type {Record<string, string>} */
export const SHAPES = { vert: "disque", jaune: "losange", rouge: "carre", bleu: "triangle", gris: "anneau", orange: "pause" };
/** @param {string | undefined} your */
export const shapeOf = (your) => (your === undefined ? undefined : SHAPES[your]);

/** @type {Record<State, string>} */
const TONES = { queued: "gris", taken: "bleu", pass: "jaune", awaiting: "rouge", waiting: "orange", served: "vert" };

/**
 * @param {Fabrique} doc
 * @param {string | undefined} your
 * @param {{ coin?: boolean }} [options]
 */
export function brand(doc, your, { coin = false } = {}) {
  const created = doc.createElement("span");
  created.className = "pastille";
  if (your !== undefined) created.dataset.ton = your;
  const shape = shapeOf(your);
  if (shape !== undefined) created.dataset.forme = shape;
  if (coin) created.dataset.pose = "coin";
  return created;
}

/**
 * @param {Fabrique} doc
 * @param {State | undefined} state
 * @param {string} word
 */
export function pill(doc, state, word) {
  const created = doc.createElement("span");
  if (state !== undefined) created.dataset.pastille = state;
  else created.className = "pilule";
  const text = doc.createElement("span");
  text.textContent = word;
  created.append(brand(doc, state === undefined ? undefined : TONES[state]), text);
  return created;
}
