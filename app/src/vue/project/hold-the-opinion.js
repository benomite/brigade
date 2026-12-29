// @ts-check
import { button } from "../components/button/button.js";
import { created } from "../components/element/element.js";

/**
 * @param {Document} document
 * @param {HTMLElement} opinion
 */
export function holdTheOpinion(document, opinion) {
  return (/** @type {import("../../removal.ts").Opinion} */ said) => {
    opinion.replaceChildren(created(document, "strong", said.titre), ...said.lignes.map((line) => created(document, "p", line)), button(document, "Got it", () => (opinion.hidden = true), { sorte: "secondaire" }));
    opinion.hidden = false;
  };
}
