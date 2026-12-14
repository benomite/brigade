// @ts-check
// The settings the kitchen applies to a project, read-only, in its Settings: one row (components/setting) per setting, with its
// value, `default: …` when the project leaves it so, and one line on what it does. `read` is the bridge's `reglagesDeLaCuisine`.

import { rowOfSetting } from "../components/setting/setting.js";
import { lineError } from "../components/line-error/line-error.js";

/** @param {any} doc @param {string} tag @param {string} text */
const block = (doc, tag, text) => Object.assign(doc.createElement(tag), { textContent: text });

/**
 * @param {any} doc
 * @param {import("./kitchen-settings-github.ts").ReadOfKitchenSettings} read
 * @returns {any[]} the rows, or the one line saying why there are none
 */
export function rowsOfKitchenSettings(doc, read) {
  if ("sans" in read) return [lineError(doc, read.detail === undefined ? read.sans : `${read.sans} ${read.detail}`, "", { classe: "dit refus" })];
  const { settings, network } = read;
  const where = read.branche === null ? "the base branch" : `\`${read.branche}\``;
  /** @param {string} name @param {string} key @param {string} value @param {boolean} isDefault @param {string} does @param {any[]} [below] */
  const row = (name, key, value, isDefault, does, below = []) => {
    const mono = block(doc, "span", isDefault ? `default: ${value}` : value);
    mono.className = "mono";
    return rowOfSetting(doc, { nom: name, cle: key, valeur: [mono], dessous: [block(doc, "p", does), ...below] });
  };
  /** @param {string[]} list @param {string} none */
  const listed = (list, none) => (list.length === 0 ? none : list.join(", "));
  const header = block(doc, "p", `Read from ${where} of the repository, as the kitchen applies them.`);
  if ("unreadable" in settings) return [header, lineError(doc, `${settings.unreadable}: nothing merges until it is fixed`, "", { classe: "dit refus" }), networkRow(doc, network)];
  const warning = settings.warning === undefined ? [] : [lineError(doc, settings.warning, "", { classe: "dit refus" })];
  const design = settings.design === "chef" ? "chef: you approve every visible change before it merges" : "auto: the pass alone judges the screens";
  return [
    header,
    ...warning,
    row("risk", "risk", listed(settings.risk, "none"), settings.risk.length === 0, "Paths that make a change risky: the pass leaves such a change to you instead of merging it alone."),
    row("release", "release", settings.release, settings.release === "auto", "Who releases what has merged: the kitchen (auto), or you (chef)."),
    row("design", "design", design, settings.design === "auto", "Who validates a visible change: you (chef), or the pass alone (auto)."),
    row("screens", "screens", listed(settings.screens, "none"), settings.screens.length === 0, "The paths that count as screens: a change touching one carries its captures."),
    networkRow(doc, network),
  ];
}

/** @param {any} doc @param {import("./kitchen-settings-github.ts").NetworkOfProject} network */
function networkRow(doc, network) {
  const none = network.hosts.length === 0;
  const mono = block(doc, "span", none ? "default: Anthropic and GitHub only" : network.hosts.join(", "));
  mono.className = "mono";
  const problems = network.problems.map((/** @type {string} */ line) => lineError(doc, line, "", { classe: "dit refus" }));
  return rowOfSetting(doc, { nom: "network allowlist", cle: "reseau", valeur: [mono], dessous: [block(doc, "p", "The hosts a cook may reach besides Anthropic and GitHub, one per line of .claude/brigade/reseau."), ...problems] });
}
