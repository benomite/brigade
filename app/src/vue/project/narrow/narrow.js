// @ts-check
// The project on a narrow screen: the phone, or a desktop window under 720px (spec 7.6). The six columns are a 3x2 grid of
// tiles, each with its name and its count, always in view; a tap on a tile shows that column's cards below, at full width,
// large first, then medium, then small. The selected tile is marked by a line in the project accent and by a check mark, never
// by color alone. The cards are components/card. This module does not touch `document`: it receives what creates an element.
// Skin: `narrow.css`, which also holds the narrow frame (bar on top, project page).

import { card } from "../../components/card/card.js";
import { shortTitle } from "../../kitchen-board/kitchen-board.js";

/** @typedef {import("../../../board/kitchen-board.ts").KitchenBoard} KitchenBoard */
/** @typedef {import("../../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {import("../../components/card/card.js").CardGestures} CardGestures */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

// The same threshold as `@media (max-width: 720px)` in narrow.css.
const SCREEN_NARROW = "(max-width: 720px)";
/** @param {any} win */
export const narrowScreen = (win) => win.matchMedia?.(SCREEN_NARROW);

const SIZES = ["large", "medium", "small"];
/** @type {Record<string, string>} */
const EMPTY = { backlog: "no ticket in the backlog", ready: "no ticket is ready", cooking: "no cook at work", pass: "no delivery waits for the pass", parked: "no ticket is parked", served: "nothing served in the last 24 h" };

/** @param {Fabrique} doc @param {string} tag @param {string} text @param {string} [className] */
const block = (doc, tag, text, className) => {
  const made = doc.createElement(tag);
  made.textContent = text;
  if (className !== undefined) made.className = className;
  return made;
};

// The column shown when the chef has not chosen one: the first with a card a human must act on, else the first with a card.
/** @param {KitchenBoard} board */
export const firstColumn = (board) => (board.columns.find(({ cards }) => cards.some(({ size }) => size === "large")) ?? board.columns.find(({ cards }) => cards.length > 0) ?? board.columns[0])?.key;

/** @param {BoardCard[]} cards */
export const bySize = (cards) => [...cards].sort((a, b) => SIZES.indexOf(a.size ?? "small") - SIZES.indexOf(b.size ?? "small"));

/**
 * `selected`: the key the chef chose, kept by the caller; `select` tells the caller a new choice.
 * @param {Fabrique} doc @param {KitchenBoard} board @param {CardGestures} gestures
 * @param {{ selected?: string, select(key: string): void }} options
 */
export function narrowBoard(doc, board, gestures, { selected, select }) {
  const epics = new Map((board.epics ?? []).map((epic) => [epic.number, epic]));
  const root = doc.createElement("div");
  root.className = "colonnes-etroites";
  const tiles = doc.createElement("div");
  tiles.className = "tuiles-de-colonnes";
  tiles.setAttribute?.("role", "tablist");
  const panel = doc.createElement("div");
  panel.className = "cartes-de-colonne";
  panel.setAttribute?.("role", "tabpanel");
  /** @type {string | undefined} */
  let shown = board.columns.some(({ key }) => key === selected) ? selected : firstColumn(board);
  const buttons = board.columns.map((column) => {
    const tile = doc.createElement("button");
    tile.className = "tuile-de-colonne";
    tile.dataset.colonne = column.title;
    tile.setAttribute?.("role", "tab");
    tile.append(block(doc, "span", column.title, "nom"), block(doc, "span", String(column.cards.length), "nombre"), block(doc, "span", "✓", "coche"));
    tile.addEventListener("click", () => {
      shown = column.key;
      select(column.key);
      draw();
    });
    return tile;
  });
  const draw = () => {
    board.columns.forEach(({ key }, rank) => {
      const on = key === shown;
      const tile = buttons[rank];
      tile.ariaSelected = String(on);
      if (on) tile.dataset.choisie = "";
      else delete tile.dataset.choisie;
    });
    const column = board.columns.find(({ key }) => key === shown);
    const list = doc.createElement("ol");
    if (column !== undefined) list.append(...bySize(column.cards).map((one) => card(doc, one, { gestures, ...(one.epic === undefined || !epics.has(one.epic) ? {} : { epic: shortTitle(epics.get(one.epic)?.title ?? "") }) })));
    panel.replaceChildren(...(column === undefined ? [] : column.cards.length === 0 ? [block(doc, "p", EMPTY[column.key] ?? "no ticket", "vide")] : [list]));
  };
  draw();
  tiles.append(...buttons);
  root.append(tiles, panel);
  return root;
}
