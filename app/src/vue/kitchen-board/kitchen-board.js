// @ts-check
// The kanban of a project on the new kitchen: the six columns the main process reads from the GitHub labels alone
// (board/kitchen-board.ts) — Backlog, Ready, Cooking, Pass, Parked, Served —, drawn in place of the plan of the kitchen
// (kitchen/kitchen.js). The columns have no color; a card is components/card, placed in the order the main process gives.
// No station: the kitchen writes none. This module does not touch `document`: it receives what creates an element — the
// view gives its own, the tests a fake.

import { card } from "../components/card/card.js";

/** @typedef {import("../../board/kitchen-board.ts").KitchenBoard} KitchenBoard */
/** @typedef {import("../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {import("../../board/kitchen-board.ts").BoardEpic} BoardEpic */
/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../components/card/card.js").CardGestures} BoardGestures */

/** @type {Record<string, string>} */
const EMPTY = {
  backlog: "no ticket in the backlog",
  ready: "no ticket is ready",
  cooking: "no cook at work",
  pass: "no delivery waits for the pass",
  parked: "no ticket is parked",
  served: "nothing served in the last 24 h",
};

/** @param {number} ms */
export const shortDuration = (ms) => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} d`;
};

/** @param {Fabrique} doc @param {string} balise @param {string} text */
const block = (doc, balise, text) => {
  const made = doc.createElement(balise);
  made.textContent = text;
  return made;
};

/** @param {string} title */
export const shortTitle = (title) => {
  const bare = title.replace(/^epic\s*[:—-]\s*/i, "").replace(/^#\d+\s*[—-]\s*/, "");
  return bare.length > 28 ? `${bare.slice(0, 27)}…` : bare;
};

/** @param {Fabrique} doc @param {KitchenBoard} board @param {BoardGestures} gestures */
export function kitchenBoardGrid(doc, board, gestures) {
  const epics = new Map((board.epics ?? []).map((epic) => [epic.number, epic]));
  const place = (/** @type {BoardCard} */ one) => card(doc, one, { gestures, ...(one.epic === undefined || !epics.has(one.epic) ? {} : { epic: shortTitle(/** @type {BoardEpic} */ (epics.get(one.epic)).title) }) });
  const grid = doc.createElement("div");
  grid.className = "colonnes kanban-de-la-cuisine";
  grid.append(
    ...board.columns.map(({ key, title, cards }) => {
      const column = doc.createElement("section");
      column.className = "colonne";
      column.dataset.colonne = title;
      if (key === "served") column.dataset.defile = "";
      const head = doc.createElement("h4");
      head.append(block(doc, "span", title), block(doc, "span", String(cards.length)));
      column.append(head);
      if (cards.length === 0) column.append(block(doc, "p", EMPTY[key] ?? "no ticket"));
      else {
        // Served has one subheading: what merged on an epic's branch and is not released yet.
        const held = cards.filter(({ notReleased }) => notReleased === true);
        const list = doc.createElement("ol");
        list.append(...cards.filter((one) => !held.includes(one)).map(place));
        if (held.length > 0) {
          const subheading = block(doc, "li", `Not released yet · ${held.length}`);
          subheading.className = "board-subheading";
          list.append(subheading, ...held.map(place));
        }
        column.append(list);
      }
      return column;
    }),
  );
  return grid;
}
