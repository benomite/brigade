// @ts-check

import { card, holderOption } from "../components/card/card.js";
import { created } from "../components/element/element.js";

/** @typedef {import("../../board/kitchen-board.ts").KitchenBoard} KitchenBoard */
/** @typedef {import("../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {import("../../board/kitchen-board.ts").BoardEpic} BoardEpic */
/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../components/card/card.js").CardGestures} BoardGestures */

/** @type {readonly { key: import("../../board/kitchen-board.ts").BoardColumnKey, title: string }[]} */
const BOARD_COLUMNS = [
  { key: "backlog", title: "Backlog" },
  { key: "ready", title: "Ready" },
  { key: "cooking", title: "Cooking" },
  { key: "pass", title: "Pass" },
  { key: "parked", title: "Parked" },
  { key: "served", title: "Served" },
];

/**
 * @param {KitchenBoard} board
 * @returns {import("../../board/kitchen-board.ts").BoardColumn[]}
 */
export const columnsOf = (board) => BOARD_COLUMNS.map(({ key, title }) => ({ key, title, cards: board.columns.find((one) => one.key === key)?.cards ?? [] }));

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

/** @param {string} title */
export const shortTitle = (title) => {
  const bare = title.replace(/^epic\s*[:—-]\s*/i, "").replace(/^#\d+\s*[—-]\s*/, "");
  return bare.length > 28 ? `${bare.slice(0, 27)}…` : bare;
};

/**
 * @param {Fabrique} doc
 * @param {KitchenBoard} board
 * @param {BoardGestures} gestures
 */
export function kitchenBoardGrid(doc, board, gestures) {
  const epics = new Map((board.epics ?? []).map((epic) => [epic.number, epic]));
  const place = (/** @type {BoardCard} */ one, /** @type {string} */ column) => card(doc, one, { gestures, ...holderOption(column), ...(one.epic === undefined || !epics.has(one.epic) ? {} : { epic: shortTitle(/** @type {BoardEpic} */ (epics.get(one.epic)).title) }) });
  const grid = doc.createElement("div");
  grid.className = "colonnes kanban-de-la-cuisine";
  grid.append(
    ...columnsOf(board).map(({ key, title, cards }) => {
      const column = doc.createElement("section");
      column.className = "colonne";
      column.dataset.colonne = title;
      if (key === "served") column.dataset.defile = "";
      const head = doc.createElement("h4");
      head.append(created(doc, "span", title), created(doc, "span", String(cards.length)));
      column.append(head);
      if (cards.length === 0) column.append(created(doc, "p", EMPTY[key] ?? "no ticket"));
      else {
        const held = cards.filter(({ notReleased }) => notReleased === true);
        const list = doc.createElement("ol");
        list.append(...cards.filter((one) => !held.includes(one)).map((one) => place(one, key)));
        if (held.length > 0) {
          const subheading = created(doc, "li", `Not released yet · ${held.length}`);
          subheading.className = "board-subheading";
          list.append(subheading, ...held.map((one) => place(one, key)));
        }
        column.append(list);
      }
      return column;
    }),
  );
  return grid;
}
