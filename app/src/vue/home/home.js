// @ts-check
// The head of Home: what the kitchen does now (`N cooks at work on M projects`), what needs a human (`N tickets
// need a human`: the first ticket with its answer buttons, the others as cream cards naming their project), and the projects that
// could not be read. It reads nothing: it draws what the app already holds for each project (`readingOf`), and does not touch
// `document`. On a narrow window every question is a card to tap, and opens full screen (`question.js`). Its skin is `home.css`; the rows of the projects are `projects/projects.js`.
import { button } from "../components/button/button.js";
import { card } from "../components/card/card.js";
import { recommendationOf } from "../bricks.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {{ kind: "waiting" } | { kind: "failed" } | { kind: "fresh" | "stale", at: number | null, cooks: number, served?: number, parked?: number }} Reading */
/** @typedef {{ nom: string, couleur?: string, lecture: Reading, attend: number }} ProjectOfHome */
/** @typedef {import("./question.js").Card} CardOfChef */

const plural = (/** @type {number} */ n, /** @type {string} */ word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const hourOf = (/** @type {number} */ at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });

// What the app holds of a project, as Home counts it: a reading that failed or is held back by the quota keeps its last state,
// told stale, and is not counted. Nothing is read here.
/** @param {import("../../facts.ts").Drawable | undefined} held @param {boolean} failing @returns {Reading} */
export function readingOf(held, failing) {
  if (held === undefined) return { kind: "waiting" };
  if (!("tableau" in held)) return { kind: "failed" };
  const { haut: top, compteurs: counters, kitchenBoard: board } = held.tableau;
  // Parked for someone other than the chef: the chef's own are the questions counted beside (home.ts, `parkedOthers`).
  const parked = board?.columns.find(({ key }) => key === "parked")?.cards.filter((one) => one.forTheChef !== true).length ?? 0;
  return { kind: failing || held.pause !== undefined ? "stale" : "fresh", at: top?.ligne.readAt ?? null, cooks: top?.ligne.cooks ?? 0, served: counters.find(({ libelle }) => libelle === "served 24 h")?.nombre, ...(parked === 0 ? {} : { parked }) };
}

// The yellow sentence of a project that could not be read, with the time of its last reading; none for a project that reads.
/** @param {Reading} reading */
export function notRead(reading) {
  if (reading.kind === "failed") return "This project could not be read.";
  return reading.kind === "stale" ? (reading.at === null ? "This project could not be read." : `Not read since ${hourOf(reading.at)}: its state may have changed`) : undefined;
}

/** @param {Fabrique} doc @param {string} tag @param {string} className @param {string} text */
const made = (doc, tag, className, text) => Object.assign(doc.createElement(tag), { className, textContent: text });

// The name of a project on a raised surface: normal text, with a square of its color beside it.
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

/**
 * @param {Fabrique} doc
 * @param {{ etroit?: boolean, projets: ProjectOfHome[], cartes: CardOfChef[], repondre(card: CardOfChef, rank: number): void, ouvrir(card: CardOfChef): void, ouvrirTicket(card: CardOfChef): void }} home
 */
export function setTheHead(doc, { etroit: narrow = false, projets: projects, cartes: cards, repondre: reply, ouvrir: open, ouvrirTicket: openTicket }) {
  const counted = projects.filter(({ lecture: reading }) => reading.kind === "fresh");
  const cooks = counted.reduce((sum, { lecture: reading }) => sum + (reading.kind === "fresh" ? reading.cooks : 0), 0);
  const cooking = counted.filter(({ lecture: reading }) => reading.kind === "fresh" && reading.cooks > 0).length;
  const mine = cards.filter(({ projet: name }) => counted.some((one) => one.nom === name));
  const needs = Math.max(mine.length, counted.reduce((sum, { attend }) => sum + attend, 0));
  // A parked ticket is never a quiet home: the head says it when nothing asks the chef.
  const parked = counted.reduce((sum, { lecture: reading }) => sum + (reading.kind === "fresh" ? (reading.parked ?? 0) : 0), 0);
  const head = [
    made(doc, "h1", "phrase-de-l-accueil", cooks === 0 ? "No cook at work" : `${plural(cooks, "cook")} at work on ${plural(cooking, "project")}`),
    made(doc, "p", "humain-de-l-accueil", needs > 0 ? `${plural(needs, "ticket")} need${needs === 1 ? "s" : ""} a human` : parked > 0 ? `${plural(parked, "ticket")} parked: the kitchen stopped on ${parked === 1 ? "it" : "them"}` : "No ticket needs a human"),
  ];
  const unread = projects.filter(({ lecture: reading }) => reading.kind === "stale" || reading.kind === "failed").length;
  if (unread > 0) head.push(made(doc, "p", "non-lus-de-l-accueil", `▲ ${plural(unread, "project")} could not be read and ${unread === 1 ? "is" : "are"} not counted.`));
  const colorOf = (/** @type {string} */ name) => projects.find((one) => one.nom === name)?.couleur;
  mine.forEach((one, rank) => {
    const { todo } = one;
    const item = made(doc, "div", "carte-de-l-accueil", "");
    if (rank === 0 && !narrow) {
      // The first one is answered here: its question and one button per choice, the recommended one filled.
      const recommended = recommendationOf(todo)?.rang;
      item.dataset.premiere = "";
      item.append(nameOf(doc, `#${one.ticket} · ${one.projet}`, colorOf(one.projet)), made(doc, "h2", "", todo.question ?? todo.resume ?? ""));
      todo.choix.forEach(({ texte: text }, at) => item.append(button(doc, text, () => reply(one, at + 1), { sorte: at + 1 === recommended ? "recommande" : "secondaire" })));
      if (todo.choix.length === 0) item.append(button(doc, "Open", () => open(one)));
    } else {
      const list = doc.createElement("ul");
      const cardOne = card(doc, { ticket: one.ticket, title: todo.question ?? todo.resume ?? "", url: "", tries: 0, pr: null, size: "large", action: "Answer" }, { gestures: { openCard: () => open(one), openIssue: () => openTicket(one), showCard: () => open(one) } });
      cardOne.firstChild.append(nameOf(doc, one.projet, colorOf(one.projet)));
      list.append(cardOne);
      item.append(list);
    }
    head.push(item);
  });
  return head;
}
