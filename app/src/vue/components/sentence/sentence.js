// @ts-check

import { created } from "../element/element.js";

/** @typedef {import("../element/element.js").Fabrique} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {string} tag
 * @param {string} text
 */
export function sentence(doc, tag, text) {
  const made = doc.createElement(tag);
  text.split("`").forEach((piece, rank) => {
    if (piece === "") return;
    if (rank % 2 === 0) made.append(piece);
    else made.append(created(doc, "code", piece, "mono"));
  });
  return made;
}
