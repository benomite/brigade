// @ts-check
// The settings the kitchen applies to a project, in its Settings: one row (components/setting) per setting, with its
// value, `default: …` when the project leaves it so, one line on what it does, and its control: changing it proposes a pull request on the
// project, and the row keeps showing the value of the base branch until it is merged. `shown` is the bridge's `reglagesDeLaCuisine`: plain strings, built in the main process.

import { rowOfSetting, saysOfSetting } from "../components/setting/setting.js";
import { lineError } from "../components/line-error/line-error.js";

/** @param {any} doc @param {string} tag @param {string} text @param {string} [className] */
const block = (doc, tag, text, className = "") => Object.assign(doc.createElement(tag), { textContent: text, className });

/** @typedef {import("../../../../runtime/src/shared/kitchen-settings-of-project.ts").ShownSettings} ShownSettings */
/** @typedef {{ key: string, value: string | string[] }} Change */
/** @typedef {{ enCours: string } | { pr: string, numero: number } | { refus: string, detail?: string }} State */

const IN_PROGRESS = "opening the pull request…";

/** @param {any} doc @param {ShownSettings["rows"][number]} one @param {State | undefined} state @param {(change: Change) => void} change */
function controlOf(doc, one, state, change) {
  const control = one.control;
  if (control === undefined) return [];
  const busy = state !== undefined && "enCours" in state;
  if (control.kind === "choice") {
    const field = doc.createElement("select");
    field.ariaLabel = `${one.name}`;
    field.disabled = busy;
    for (const option of control.options) field.append(Object.assign(doc.createElement("option"), { value: option, textContent: option }));
    field.value = control.current;
    field.addEventListener("change", () => {
      if (field.value !== control.current) change({ key: one.key, value: field.value });
    });
    return [field];
  }
  // One entry per line; applies when the field is left or changed, like every other control.
  const field = doc.createElement("textarea");
  field.ariaLabel = `${one.name}, one per line`;
  field.disabled = busy;
  field.spellcheck = false;
  field.value = control.items.join("\n");
  field.addEventListener("change", () => change({ key: one.key, value: String(field.value).split("\n").map((/** @type {string} */ line) => line.trim()).filter((/** @type {string} */ line) => line !== "") }));
  return [field];
}

/**
 * @param {any} doc @param {ShownSettings} shown
 * @param {{ etats?: ReadonlyMap<string, State>, changer?: (change: Change) => void, ouvrir?: (url: string) => void }} [gestes]
 * @returns {any[]}
 */
export function rowsOfKitchenSettings(doc, shown, { etats: states = new Map(), changer: change = () => {}, ouvrir: open = () => {} } = {}) {
  const { header, errors, rows } = shown;
  const error = (/** @type {string} */ line) => lineError(doc, line, "", { classe: "dit refus" });
  const says = (/** @type {State | undefined} */ state) => (state === undefined ? [] : "enCours" in state ? saysOfSetting(doc, state) : saysOfSetting(doc, state, { ouvrir: open }));
  return [
    ...(header === null ? [] : [block(doc, "p", header)]),
    ...errors.map(error),
    ...rows.map((one) =>
      rowOfSetting(doc, {
        nom: one.name,
        cle: one.key,
        valeur: [block(doc, "span", one.value, "mono")],
        controle: controlOf(doc, one, states.get(one.key), change),
        depot: one.control !== undefined,
        dessous: [block(doc, "p", one.does), ...one.problems.map(error), ...says(states.get(one.key))],
      }),
    ),
  ];
}
