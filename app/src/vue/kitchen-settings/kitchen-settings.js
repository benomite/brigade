// @ts-check
// The settings the kitchen applies to a project, read-only, in its Settings: one row (components/setting) per setting, with its
// value, `default: …` when the project leaves it so, and one line on what it does. `read` is the bridge's `reglagesDeLaCuisine`.

import { rowOfSetting } from "../components/setting/setting.js";
import { lineError } from "../components/line-error/line-error.js";
import { shownKitchenSettings } from "../../../../runtime/src/shared/kitchen-settings-of-project.ts";

/** @param {any} doc @param {string} tag @param {string} text @param {string} [className] */
const block = (doc, tag, text, className = "") => Object.assign(doc.createElement(tag), { textContent: text, className });

/** @param {any} doc @param {import("../../../../runtime/src/shared/kitchen-settings-of-project.ts").ReadOfKitchenSettings} read @returns {any[]} */
export function rowsOfKitchenSettings(doc, read) {
  const { header, errors, rows } = shownKitchenSettings(read);
  const error = (/** @type {string} */ line) => lineError(doc, line, "", { classe: "dit refus" });
  return [
    ...(header === null ? [] : [block(doc, "p", header)]),
    ...errors.map(error),
    ...rows.map((one) => rowOfSetting(doc, { nom: one.name, cle: one.key, valeur: [block(doc, "span", one.value, "mono")], dessous: [block(doc, "p", one.does), ...one.problems.map(error)] })),
  ];
}
