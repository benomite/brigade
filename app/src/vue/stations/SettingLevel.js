// @ts-check

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {"project" | "machine" | "you"} Level */

/** @type {Readonly<Record<Level, { libelle: string, survol: string }>>} */
import { THIS_COMPUTER } from "../lexicon/lexicon.js";
export const LEVELS_SAID = {
  project: { libelle: "project", survol: "kept in the project's repository: shared with everyone who clones it, and changed by a pull request" },
  machine: { libelle: THIS_COMPUTER, survol: `kept on ${THIS_COMPUTER}'s station: private, never written to the repository` },
  you: { libelle: "you", survol: "your preference in the app: it follows you, not the project" },
};

/**
 * @param {Fabrique} doc
 * @param {Level} level
 */
export function levelSetting(doc, level) {
  const said = LEVELS_SAID[level];
  if (said === undefined) throw new Error(`unknown setting level "${level}"`);
  const brand = doc.createElement("span");
  brand.className = "niveau";
  brand.dataset.niveau = level;
  brand.textContent = said.libelle;
  brand.title = said.survol;
  return brand;
}
