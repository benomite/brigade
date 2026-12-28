// @ts-check

import { recommendationOf } from "../recommendation/recommendation.js";
import { answerSaid, seenOfTheCard } from "../components/card-todo/card-todo.js";
import { button } from "../components/button/button.js";
import { parkedTodo } from "../parked/parked-todo.js";
import { CHEF, chefRecords } from "../parked/records.js";
import { OPEN_DESIGN } from "../lexicon/lexicon.js";
import { isRed } from "../todo/todo.js";

/** @typedef {import("../../facts.ts").Card} Card */
/** @typedef {import("../../facts.ts").Column} Column */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @param {readonly Column[]} columns */
export const whatAwaitingYou = (columns) => {
  const seenOnes = new Set();
  return columns.flatMap(({ cartes: cards }) => cards.filter(isRed)).filter(({ ticket }) => (seenOnes.has(ticket) ? false : (seenOnes.add(ticket), true)));
};

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (/** @type {number} */ n) => String(n).padStart(2, "0");
/** @param {string} iso */
const dayUtc = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : `${date.getUTCDate()} ${MONTH[date.getUTCMonth()]}, ${two(date.getUTCHours())}:${two(date.getUTCMinutes())} UTC`;
};

/** @param {NonNullable<Card["parque"]>} parque */
const saysParked = ({ qui: who, jusqua: until }) => `parked — waits for ${who}, ${until === null ? "no date set" : `until ${dayUtc(until)}`}`;

/** @param {Fabrique} doc @param {NonNullable<Card["parque"]>} parked */
export function lineParked(doc, parked) {
  const line = doc.createElement("p");
  line.className = "parque";
  line.textContent = saysParked(parked);
  return line;
}

/** @typedef {"repondre"} KindOfAction */
/** @typedef {{ texte: string, recommande: boolean, sorte: KindOfAction, reponse?: import("../../card-todo.ts").Answer, ouvre?: true }} ActionOfTodo */
/** @typedef {{ etat: (ticket: number, todo: import("../../card-todo.ts").CardOfTodo) => import("../components/card-todo/card-todo.js").State, jouer: (ticket: number, kind: KindOfAction, answer?: import("../../card-todo.ts").Answer) => void }} ActionsOfTodo */

const READ_ONLY = "read-only: nothing is decided from here";

/** @param {Card} card @param {ActionsOfTodo} actions @returns {ActionOfTodo[]} */
export function actionsOfTodo(card, actions) {
  const { todo } = card;
  if (todo === undefined) return [];
  if (!["repos", "refus"].includes(seenOfTheCard(todo, actions.etat(card.ticket, todo)).vu)) return [];
  if (todo.design !== undefined) return [{ texte: OPEN_DESIGN[todo.design], recommande: true, sorte: "repondre", ouvre: true }];
  if (todo.choix.length === 0 && todo.repondre !== undefined) return [{ texte: todo.repondre, recommande: true, sorte: "repondre", ouvre: true }];
  const recommended = recommendationOf(todo)?.rang;
  return todo.choix.map(({ texte: text }, rank) => ({ texte: text, recommande: rank + 1 === recommended, sorte: "repondre", reponse: { question: todo.question, choix: rank + 1 } }));
}

/**
 * @param {Fabrique} doc @param {{ cartes: readonly Card[], ouvrir: (card: Card) => void, gestes?: ActionsOfTodo,
 * deplie: { ouvert: boolean }, answered?: Map<number, string>, later?: Set<number> }} todo
 */
export function setTheTodo(doc, { cartes: cards, ouvrir: open, gestes: actions, deplie: unfolded, answered = new Map(), later = new Set() }) {
  const present = new Set(cards.map(({ ticket }) => ticket));
  for (const ticket of [...answered.keys(), ...later]) if (!present.has(ticket)) void (answered.delete(ticket), later.delete(ticket));
  for (const { ticket, todo } of cards) {
    if (actions === undefined || todo === undefined) continue;
    const state = actions.etat(ticket, todo);
    const seen = seenOfTheCard(todo, state);
    if (seen.vu === "refus") answered.delete(ticket);
    else if (seen.vu === "attente" || seen.vu === "jouee") answered.set(ticket, seen.reponse);
    else if (state.etape === "envoi" && !answered.has(ticket)) answered.set(ticket, answerSaid(todo, state.reponse));
  }
  if (cards.length === 0) return undefined;
  const byTicket = new Map(cards.map((card) => [card.ticket, { carte: card, siens: actions === undefined ? [] : actionsOfTodo(card, actions) }]));
  /** @param {number} ticket */
  const of = (ticket) => /** @type {{ carte: Card, siens: ActionOfTodo[] }} */ (byTicket.get(ticket));
  const entries = () =>
    parkedTodo(doc, {
      records: chefRecords(cards),
      chef: CHEF,
      choices: ({ ticket }) => of(ticket).siens,
      answer: (ticket, text) => {
        const action = of(ticket).siens.find((itsOwn) => itsOwn.texte === text);
        if (action !== undefined && action.ouvre !== true) actions?.jouer(ticket, action.sorte, action.reponse);
      },
      ...(actions === undefined ? { readOnly: READ_ONLY } : { answered, later }),
      open: (ticket) => open(of(ticket).carte),
      openTitle: (ticket) => {
        const { parque: parked } = of(ticket).carte;
        return parked === undefined ? `open #${ticket}'s card` : `open #${ticket}'s card — ${saysParked(parked)}`;
      },
    });
  const opinion = doc.createElement("div");
  opinion.className = "avis-du-todo";
  const list = entries();
  opinion.append(list);
  if (cards.length > 1) {
    const set = () => {
      if (unfolded.ouvert) opinion.dataset.autres = "";
      else delete opinion.dataset.autres;
      line.ariaExpanded = String(unfolded.ouvert);
    };
    const line = button(doc, `${cards.length - 1} more ${cards.length === 2 ? "waits" : "wait"} for you`, () => { unfolded.ouvert = !unfolded.ouvert; set(); }, { sorte: "discret" });
    line.className += " ligne-du-todo";
    line.title = "open your TODO: each ticket, its question and its buttons";
    set();
    opinion.append(line);
  }
  return opinion;
}

/** @param {readonly any[]} message */
export const aOneAction = (message) => message.some((element) => element.querySelectorAll("button").length > 0);

