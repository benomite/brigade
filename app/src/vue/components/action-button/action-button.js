// @ts-check

import { button } from "../button/button.js";
import { hover } from "../hover/hover.js";

/** @typedef {import("../element/element.js").Fabrique} Fabrique */

/**
 * @param {unknown} price
 * @returns {string}
 */
export function priceSays(price) {
  if (typeof price === "number") return price > 0 ? String(price) : "";
  return typeof price === "string" ? price.trim() : "";
}

/**
 * @param {Fabrique} doc
 * @param {string} wording
 * @param {() => void} action
 * @param {{ recommande?: boolean, sorte?: import("../button/button.js").Kind, grand?: boolean, coupe?: boolean, prix?: number | string | null }} [options]
 */
export function buttonAction(doc, wording, action, { recommande: recommended = false, sorte: kind, grand = false, coupe: cut = false, prix: price } = {}) {
  const group = doc.createElement("span");
  group.className = "action";
  group.append(button(doc, wording, action, { sorte: recommended ? "recommande" : kind, grand, coupe: cut }));
  const cost = priceSays(price);
  if (cost !== "") group.append(hover(doc, cost));
  return group;
}
