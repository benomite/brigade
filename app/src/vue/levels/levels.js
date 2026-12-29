// @ts-check

import { LEVELS_SAID, levelSetting } from "../stations/SettingLevel.js";

export { LEVELS_SAID };

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../stations/SettingLevel.js").Level} Level */

/** @type {Readonly<Record<string, Level>>} */
export const LEVELS = {
  dossier: "machine",
  claude: "machine",
  moteur: "machine",
  couleurs: "you",
  sigle: "you",
  "barre-de-menus": "you",
};

/**
 * @param {Fabrique} doc
 * @param {string} key
 */
export function levelOf(doc, key) {
  const level = LEVELS[key];
  if (level === undefined) throw new Error(`setting "${key}" has no level in levels.js`);
  return levelSetting(doc, level);
}
