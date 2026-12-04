// @ts-check
// The 480px ticket sheet (spec 7.2): what the board knows, then what the main process read on GitHub when it opened
// (details-github.ts). GitHub's text goes in with `textContent`: never HTML, never an image. This module does not touch
// `document`: it receives what creates an element (a fake in the tests). Skin: `sheet.css`.

import { RETRY } from "../lexicon.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../../details-github.ts").Details | undefined} Details */
/** @typedef {{ projet: string, ticket: number, colonne?: string, titre?: string, fait?: string, lignes: [string, string][], details: Details, bouton: (text: string, gesture: () => void) => any, fermer: any, relire: () => void, pied: any[] }} Model */

/** @param {Fabrique} doc @param {string} tag @param {string} text @param {string} [className] */
const block = (doc, tag, text, className) => {
  const made = doc.createElement(tag);
  made.textContent = text;
  if (className !== undefined) made.className = className;
  return made;
};
/** @param {Fabrique} doc @param {string} title @param {any[]} body */
const section = (doc, title, body) => {
  const made = doc.createElement("section");
  made.append(block(doc, "h4", title), ...body);
  return made;
};
const WORDS = { filed: "filed", taken: "taken by a cook", delivered: "delivered", "sent back": "sent back", parked: "parked", answered: "answered", merged: "merged", released: "released" };

/** @param {Fabrique} doc @param {Model} m */
export function renderSheet(doc, m) {
  const { details: d } = m;
  const head = doc.createElement("header");
  head.append(block(doc, "span", m.projet), m.fermer);
  const rows = [...m.lignes];
  if (d !== undefined && !("sans" in d)) {
    if (d.epic !== undefined && !rows.some(([name]) => name === "epic")) rows.push(["epic", `#${d.epic}`]);
    if (d.waitsFor !== undefined && d.waitsFor.length > 0 && !rows.some(([name]) => name === "waits for")) rows.push(["waits for", d.waitsFor.map((n) => `#${n}`).join(", ")]);
  }
  const list = doc.createElement("dl");
  for (const [name, value] of rows) {
    const row = doc.createElement("div");
    row.append(block(doc, "dt", name), block(doc, "dd", value));
    list.append(row);
  }
  const out = [head, block(doc, "p", `#${m.ticket}${m.colonne === undefined ? "" : ` · ${m.colonne}`}`, "numero mono")];
  if (m.titre !== undefined) out.push(block(doc, "h3", m.titre));
  if (m.fait !== undefined) out.push(block(doc, "p", m.fait, "fait"));
  if (rows.length > 0) out.push(list);
  if (d === undefined) out.push(block(doc, "p", "Reading the details on GitHub…", "lecture"));
  else if ("sans" in d) {
    const lost = doc.createElement("p");
    lost.className = "sans";
    lost.append(block(doc, "span", `The rest could not be read: ${d.sans.replace(/^not read: /, "")}`), m.bouton(RETRY, m.relire));
    out.push(lost);
  } else {
    if (d.refusal !== undefined) out.push(section(doc, "Latest refusal", [block(doc, "p", d.refusal, "texte")]));
    out.push(section(doc, "What it asks", [block(doc, "p", d.asks, "texte")]));
    if (d.done !== undefined) out.push(section(doc, "What was done", [block(doc, "p", d.done, "texte")]));
    const history = doc.createElement("ol");
    history.append(...d.history.map(({ event, at, try: n }) => block(doc, "li", `${at.slice(0, 10)} ${at.slice(11, 16)} · ${WORDS[event]}${n === undefined ? "" : `, try ${n}`}`)));
    out.push(section(doc, "History", d.history.length === 0 ? [block(doc, "p", "No dated fact.")] : [history]));
  }
  return [...out, ...m.pied];
}
