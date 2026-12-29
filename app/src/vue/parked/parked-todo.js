// @ts-check

import { button } from "../components/button/button.js";
import { waitingFor } from "./records.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("./records.js").ParkedRecord} ParkedRecord */
/** @typedef {{ texte: string, recommande?: boolean, ouvre?: boolean }} Choice */
/**
 * @typedef {{ records: readonly ParkedRecord[], chef: string, choices: readonly string[] | ((record: ParkedRecord) => readonly Choice[]),
 *   answer: (ticket: number, choice: string) => unknown, readOnly?: string, open?: (ticket: number) => void,
 *   openTitle?: (ticket: number) => string,
 *   answered?: Map<number, string>, later?: Set<number> }} Options
 */

const NO_WHAT = "for what: not given";
const NO_UNTIL = "no date set";
/** @param {number} n */
const headOf = (n) => `TODO (${n})`;
export const LATER = "later";
export const ANSWERED = "answered";
export const KEY_OF_ENTRY = "entree-du-todo";
const CHOICE_KEYS = ["1", "2", "3", "4", "5"];
const TYPING = ["INPUT", "TEXTAREA", "SELECT"];

/** @param {Fabrique} doc @param {ParkedRecord} record */
function whoAndWhen(doc, { who, what, until }) {
  const line = doc.createElement("span");
  line.className = "qui-jusqua";
  line.textContent = [`waits for ${who}`, ...(what === null ? [NO_WHAT] : []), until === null ? NO_UNTIL : `until ${until}`].join(" · ");
  return line;
}

/** @param {Fabrique} doc @param {Options} options */
export function parkedTodo(doc, { records, chef, choices, answer, readOnly, open, openTitle = (ticket) => `open #${ticket}'s card`, answered = new Map(), later = new Set() }) {
  const itsOwn = waitingFor(records, chef);
  const frame = doc.createElement("div");
  frame.className = "todo-du-rail";
  frame.ariaLabel = "What awaits you";
  const head = doc.createElement("p");
  head.className = "tete-du-todo";
  let remaining = itsOwn.filter(({ ticket }) => !answered.has(ticket)).length;
  head.textContent = headOf(remaining);
  const list = doc.createElement("ol");
  list.className = "entrees-du-todo";
  list.append(
    ...itsOwn.map((record) => {
      const { ticket } = record;
      const item = doc.createElement("li");
      item.className = "entree-du-todo";
      item.dataset.ticket = String(ticket);
      const name = `#${ticket}${record.title === undefined ? "" : ` ${record.title}`}`;
      const folded = doc.createElement("span");
      folded.className = "pli-du-todo";
      /** @param {string} text */
      const foldTo = (text) => {
        folded.textContent = `${name} · ${text}`;
        for (const child of item.children) child.hidden = child !== folded;
        if (folded.parentElement !== item) item.append(folded);
        item.dataset.plie = "";
      };
      const said = answered.get(ticket);
      if (said !== undefined) {
        foldTo(`${ANSWERED}: “${said}”`);
        return item;
      }
      if (open === undefined) item.append(Object.assign(doc.createElement("strong"), { textContent: name }));
      else item.append(Object.assign(button(doc, name, () => open(ticket), { sorte: "discret" }), { title: openTitle(ticket) }));
      if (record.what !== null) item.append(Object.assign(doc.createElement("p"), { className: "demande-du-todo", textContent: record.what }));
      item.append(whoAndWhen(doc, record));
      if (readOnly !== undefined) return item;
      /** @type {readonly Choice[]} */
      const theChoice = typeof choices === "function" ? choices(record) : choices.map((text) => ({ texte: text }));
      const next = () => {
        /** @type {any[]} */
        const all = [...list.children];
        const others = all.filter((other) => other.tabIndex === 0 && !("plie" in other.dataset));
        return others.find((other) => all.indexOf(other) > all.indexOf(item)) ?? others.find((other) => other !== item);
      };
      /** @param {Choice} choice */
      const choose = ({ texte: text, ouvre: opens }) => {
        if (opens === true && open !== undefined) return open(ticket);
        if (answered.has(ticket)) return;
        answered.set(ticket, text);
        later.delete(ticket);
        remaining -= 1;
        head.textContent = headOf(remaining);
        foldTo(`${ANSWERED}: “${text}”`);
        item.tabIndex = -1;
        next()?.focus();
        answer(ticket, text);
      };
      const buttons = theChoice.map((choice) => button(doc, choice.texte, () => choose(choice), { sorte: choice.recommande === true ? "recommande" : "secondaire" }));
      if (buttons.length > 0) {
        const answers = doc.createElement("div");
        answers.className = "reponses-du-todo";
        answers.append(...buttons);
        item.append(answers);
      }
      item.tabIndex = 0;
      item.dataset.cle = `${KEY_OF_ENTRY}#${ticket}`;
      item.dataset.champ = KEY_OF_ENTRY;
      const unfold = () => {
        later.delete(ticket);
        delete item.dataset.plie;
        folded.remove();
        for (const child of item.children) child.hidden = false;
      };
      folded.title = "Enter opens it again";
      folded.addEventListener("click", unfold);
      if (later.has(ticket)) foldTo(LATER);
      item.addEventListener("keydown", (/** @type {KeyboardEvent} */ event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || TYPING.includes(/** @type {any} */ (event.target)?.tagName)) return;
        const folds = "plie" in item.dataset;
        if (event.key === "Escape" && !folds) {
          later.add(ticket);
          foldTo(LATER);
        } else if (event.key === "Enter" && event.target === item) {
          if (folds) unfold();
          else {
            const recommended = theChoice.find(({ recommande }) => recommande === true);
            if (recommended === undefined) return;
            choose(recommended);
          }
        } else if (!folds && CHOICE_KEYS.includes(event.key) && theChoice[Number(event.key) - 1] !== undefined) choose(/** @type {Choice} */ (theChoice[Number(event.key) - 1]));
        else return;
        event.preventDefault();
        event.stopPropagation();
      });
      return item;
    }),
  );
  frame.append(head, list);
  return frame;
}
