// @ts-check

import { created } from "../element/element.js";

/** @typedef {import("../element/element.js").Fabrique} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {{ titre: string, resume: string, aide?: string, ouvert?: boolean, basculer?: (opened: boolean) => void }} ligne
 * @param {any[]} content
 */
export function folded(doc, { titre: title, resume, aide: help, ouvert: opened = false, basculer: toggle }, content) {
  const root = doc.createElement("details");
  root.className = "replie";
  root.open = opened;
  const head = doc.createElement("summary");
  if (help !== undefined) head.title = help;
  head.append(created(doc, "strong", title), created(doc, "span", resume, "resume"));
  root.append(head, ...content);
  root.addEventListener("toggle", () => toggle?.(root.open === true));
  return root;
}
