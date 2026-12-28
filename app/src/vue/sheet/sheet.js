// @ts-check
// The ticket sheet, a popup: a title band, the card's facts on the left, the conversation with its second on the right: what the board knows, then what the main process read on GitHub when it opened
// (details-github.ts). GitHub's text goes in with `textContent`: never HTML, never an image. This module does not touch
// `document`: it receives what creates an element (a fake in the tests). Skin: `sheet.css`.

import { RETRY } from "../lexicon.js";
import { renderTimeline } from "./timeline.js";
import { block } from "../bricks.js";
import { WORDS, nameOfRun } from "../stations/engines.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../../details-github.ts").Details | undefined} Details */
/** @typedef {import("../../card-conversations.ts").Conversation} Conversation */
/** @typedef {{ projet: string, ticket: number, colonne?: string, titre?: string, fait?: string, lignes: [string, string][], details: Details, bouton: (text: string, gesture: () => void) => any, fermer: any, relire: () => void, gestes: any, pied: any[], conversation?: Conversation, refus?: string, brouillon: string, surBrouillon: (text: string) => void, envoyer: (text: string) => void }} Model */

/** @param {readonly number[]} tickets @returns {[string, string]} */
export const waitsForRow = (tickets) => ["waits for", `${tickets.map((n) => `#${n}`).join(", ")}, still open: this ticket depends on ${tickets.length === 1 ? "it" : "them"}`];

/** @param {Fabrique} doc @param {string} title @param {any[]} body */
const section = (doc, title, body) => {
  const made = doc.createElement("section");
  made.append(block(doc, "h4", title), ...body);
  return made;
};

/** @param {Fabrique} doc @param {Model} m */
function renderConversation(doc, m) {
  const { conversation: talk } = m;
  const messages = talk?.messages ?? [];
  const section = doc.createElement("section");
  section.className = "conversation";
  section.ariaLabel = `the conversation about #${m.ticket}`;
  const thread = doc.createElement("div");
  thread.className = "fil";
  thread.ariaLive = "polite";
  if (messages.length === 0) thread.append(block(doc, "p", "Nothing said yet. Your first message starts the second on this card.", "vide"));
  for (const { de: from, texte: text } of messages) {
    thread.append(from === "chef" ? block(doc, "p", text, "message-chef") : from === "second" ? secondsLine(doc, text) : block(doc, "p", text, "note-fil"));
  }
  const waiting = talk?.enCours === true;
  if (waiting) {
    const line = block(doc, "p", "The second is answering…", "attente");
    line.dataset.etat = "attente";
    thread.append(line);
  }
  const reason = talk?.erreur ?? m.refus;
  if (!waiting && reason !== undefined) {
    const lost = doc.createElement("p");
    lost.className = "erreur-fil";
    lost.dataset.etat = "erreur";
    const last = messages.findLast(({ de: from }) => from === "chef");
    lost.append(block(doc, "span", `The second could not answer: ${reason}`));
    if (last !== undefined) lost.append(m.bouton(RETRY, () => m.envoyer(last.texte)));
    thread.append(lost);
  }
  const field = doc.createElement("input");
  field.type = "text";
  field.className = "champ-second";
  field.ariaLabel = `message to the second about #${m.ticket}`;
  field.placeholder = waiting ? "Wait for the answer…" : `Ask the second about #${m.ticket}…`;
  field.value = m.brouillon;
  field.disabled = waiting;
  const send = () => {
    const text = field.value;
    if (waiting || text.trim() === "") return;
    m.surBrouillon("");
    m.envoyer(text);
  };
  field.addEventListener("input", () => m.surBrouillon(field.value));
  field.addEventListener("keydown", (/** @type {KeyboardEvent} */ event) => {
    if (event.key !== "Enter") return;
    event.preventDefault?.();
    send();
  });
  const go = m.bouton("Send", send);
  go.className = "envoyer";
  go.disabled = waiting;
  const foot = doc.createElement("div");
  foot.className = "pied-fil";
  foot.append(field, go);
  section.append(thread, foot);
  return section;
}
/** @param {Fabrique} doc @param {string} text */
function secondsLine(doc, text) {
  const made = doc.createElement("div");
  made.className = "message-second";
  made.append(block(doc, "span", "second", "qui"), block(doc, "p", text, "texte"));
  return made;
}

/** @param {Fabrique} doc @param {Model} m */
export function renderSheet(doc, m) {
  const { details: d } = m;
  const rows = [...m.lignes];
  if (d !== undefined && !("sans" in d)) {
    if (d.epic !== undefined && !rows.some(([name]) => name === "epic")) rows.push(["epic", `#${d.epic}`]);
    if (d.engine !== undefined && !rows.some(([name]) => name === WORDS.moteur)) rows.push([WORDS.moteur, nameOfRun(d.engine)]);
    if (d.waitsFor !== undefined && d.waitsFor.length > 0 && !rows.some(([name]) => name === "waits for")) rows.push(waitsForRow(d.waitsFor));
  }
  const list = doc.createElement("dl");
  for (const [name, value] of rows) {
    const row = doc.createElement("div");
    row.append(block(doc, "dt", name), block(doc, "dd", value));
    list.append(row);
  }
  const out = [];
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
    out.push(section(doc, "History", d.history.length === 0 ? [block(doc, "p", "No dated fact.")] : renderTimeline(doc, `${m.projet}#${m.ticket}`, d.history)));
  }
  const head = doc.createElement("header");
  const title = doc.createElement("div");
  title.className = "titre-fiche";
  title.append(block(doc, "p", `${m.projet} · #${m.ticket}${m.colonne === undefined ? "" : ` · ${m.colonne}`}`, "numero mono"));
  if (m.titre !== undefined) title.append(block(doc, "h3", m.titre));
  const gestures = doc.createElement("div");
  gestures.className = "gestes-bandeau";
  gestures.append(m.gestes, m.fermer);
  head.append(title, gestures);
  const facts = doc.createElement("div");
  facts.className = "faits";
  facts.append(...(m.fait === undefined ? [] : [block(doc, "p", m.fait, "fait")]), ...out, ...m.pied);
  const body = doc.createElement("div");
  body.className = "corps";
  body.append(facts, renderConversation(doc, m));
  return [head, body];
}
