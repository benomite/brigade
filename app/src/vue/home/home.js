// @ts-check

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ kind: "waiting" } | { kind: "failed" } | { kind: "fresh" | "stale", at: number | null, cooks: number, served?: number, parked?: number }} Reading */
/** @typedef {{ nom: string, couleur?: string, lecture: Reading, attend: number }} ProjectOfHome */

const plural = (/** @type {number} */ n, /** @type {string} */ word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const hourOf = (/** @type {number} */ at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

/** @param {import("../../facts.ts").Drawable | undefined} held @param {boolean} failing @returns {Reading} */
export function readingOf(held, failing) {
  if (held === undefined) return { kind: "waiting" };
  if (!("tableau" in held)) return { kind: "failed" };
  const { haut: top, compteurs: counters, kitchenBoard: board } = held.tableau;
  const parked = board?.columns.find(({ key }) => key === "parked")?.cards.filter((one) => one.forTheChef !== true).length ?? 0;
  return { kind: failing || held.pause !== undefined ? "stale" : "fresh", at: top?.ligne.readAt ?? null, cooks: top?.ligne.cooks ?? 0, served: counters.find(({ libelle }) => libelle === "served 24 h")?.nombre, ...(parked === 0 ? {} : { parked }) };
}

export const NOTHING_WAITS = "No ticket needs a human";
export const QUIET = "nothing cooking, nothing waits for you";

/** @param {string} name @param {Reading} reading @param {number} awaiting @returns {import("../../home.ts").LineOfProject | undefined} */
export function lineOfReading(name, reading, awaiting) {
  if (reading.kind !== "fresh") return undefined;
  const parked = reading.parked ?? 0;
  const parts = [...(awaiting > 0 ? [`${plural(awaiting, "decision")} await${awaiting === 1 ? "s" : ""} you`] : []), ...(parked > 0 ? [`the kitchen stopped on ${plural(parked, "ticket")}`] : []), ...(reading.cooks > 0 ? [`${reading.cooks} cooking`] : [])];
  return { nom: name, ton: awaiting > 0 || parked > 0 ? "jaune" : "vert", dit: parts.length === 0 ? QUIET : parts.join(" · "), survol: "", ...(awaiting > 0 ? { attend: awaiting } : {}) };
}

/** @param {Reading} reading */
export function notRead(reading) {
  if (reading.kind === "failed") return "This project could not be read.";
  return reading.kind === "stale" ? (reading.at === null ? "This project could not be read." : `Not read since ${hourOf(reading.at)}: its state may have changed`) : undefined;
}

/** @param {Fabrique} doc @param {string} tag @param {string} className @param {string} text */
const made = (doc, tag, className, text) => Object.assign(doc.createElement(tag), { className, textContent: text });

/** @param {Fabrique} doc @param {string} name @param {string | undefined} color */
export function nameOf(doc, name, color) {
  const root = made(doc, "span", "nom-de-projet", "");
  if (color !== undefined) {
    const square = Object.assign(made(doc, "span", "carre-de-projet", ""), { ariaHidden: "true" });
    square.style.setProperty("--teinte", color);
    root.append(square);
  }
  root.append(name);
  return root;
}

/** @param {Fabrique} doc @param {{ projets: ProjectOfHome[] }} home */
export function setTheHead(doc, { projets: projects }) {
  const counted = projects.filter(({ lecture: reading }) => reading.kind === "fresh");
  const cooks = counted.reduce((sum, { lecture: reading }) => sum + (reading.kind === "fresh" ? reading.cooks : 0), 0);
  const cooking = counted.filter(({ lecture: reading }) => reading.kind === "fresh" && reading.cooks > 0).length;
  const needs = counted.reduce((sum, { attend }) => sum + attend, 0);
  const parked = counted.reduce((sum, { lecture: reading }) => sum + (reading.kind === "fresh" ? (reading.parked ?? 0) : 0), 0);
  const head = [
    made(doc, "h1", "phrase-de-l-accueil", cooks === 0 ? "No cook at work" : `${plural(cooks, "cook")} at work on ${plural(cooking, "project")}`),
    made(doc, "p", "humain-de-l-accueil", needs > 0 ? `${plural(needs, "ticket")} need${needs === 1 ? "s" : ""} a human` : parked > 0 ? `${plural(parked, "ticket")} parked: the kitchen stopped on ${parked === 1 ? "it" : "them"}` : NOTHING_WAITS),
  ];
  const unread = projects.filter(({ lecture: reading }) => reading.kind === "stale" || reading.kind === "failed").length;
  if (unread > 0) head.push(made(doc, "p", "non-lus-de-l-accueil", `▲ ${plural(unread, "project")} could not be read and ${unread === 1 ? "is" : "are"} not counted.`));
  return head;
}
