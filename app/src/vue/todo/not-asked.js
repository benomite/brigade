// @ts-check
import { lineError } from "../components/line-error/line-error.js";

/** @typedef {import("../../facts.ts").Card} Card */

/**
 * @param {import("../components/element/element.js").Fabrique} doc
 * @param {readonly Card[]} cards
 * @returns {HTMLElement | undefined}
 */
export function setTheUnasked(doc, cards) {
  const seen = new Set();
  const unasked = cards.filter(({ unasked, ticket }) => unasked === true && !seen.has(ticket) && seen.add(ticket));
  if (unasked.length === 0) return undefined;
  const frame = doc.createElement("div");
  frame.className = "sans-question";
  for (const { ticket, titre: title, ligne: line, signal: next } of unasked) {
    frame.append(lineError(doc, `#${ticket}${title === undefined ? "" : ` ${title}`} · ${line}.`, "", { classe: "sans-question-echec" }));
    frame.append(Object.assign(doc.createElement("p"), { className: "sans-question-suite", textContent: `${next}.` }));
  }
  return frame;
}
