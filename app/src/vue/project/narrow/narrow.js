// @ts-check

import { card, holderOption } from "../../components/card/card.js";
import { columnsOf, shortTitle } from "../../kitchen-board/kitchen-board.js";
import { created } from "../../components/element/element.js";

/** @typedef {import("../../../board/kitchen-board.ts").KitchenBoard} KitchenBoard */
/** @typedef {import("../../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {import("../../components/card/card.js").CardGestures} CardGestures */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

const SCREEN_NARROW = "(max-width: 720px)";
/** @param {any} win */
export const narrowScreen = (win) => win.matchMedia?.(SCREEN_NARROW);

const SIZES = ["large", "medium", "small"];
/** @type {Record<string, string>} */
const EMPTY = { backlog: "no ticket in the backlog", ready: "no ticket is ready", cooking: "no cook at work", pass: "no delivery waits for the pass", parked: "no ticket is parked", served: "nothing served in the last 24 h" };

/** @param {KitchenBoard} board */
export const firstColumn = (board) => {
  const columns = columnsOf(board);
  return (columns.find(({ cards }) => cards.some(({ size }) => size === "large")) ?? columns.find(({ cards }) => cards.length > 0) ?? columns[0])?.key;
};

/** @param {BoardCard[]} cards */
export const bySize = (cards) => [...cards].sort((a, b) => SIZES.indexOf(a.size ?? "small") - SIZES.indexOf(b.size ?? "small"));

/**
 * @param {Fabrique} doc @param {KitchenBoard} given @param {CardGestures} gestures
 * @param {{ selected?: string, select(key: string): void }} options
 */
export function narrowBoard(doc, given, gestures, { selected, select }) {
  const board = { ...given, columns: columnsOf(given) };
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
    tile.append(created(doc, "span", "", "coche"), created(doc, "span", column.title, "nom"), created(doc, "span", String(column.cards.length), "nombre"));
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
    if (column !== undefined) list.append(...bySize(column.cards).map((one) => card(doc, one, { gestures, ...holderOption(column.key), ...(one.epic === undefined || !epics.has(one.epic) ? {} : { epic: shortTitle(epics.get(one.epic)?.title ?? "") }) })));
    panel.replaceChildren(...(column === undefined ? [] : column.cards.length === 0 ? [created(doc, "p", EMPTY[column.key] ?? "no ticket", "vide")] : [list]));
  };
  draw();
  tiles.append(...buttons);
  root.append(tiles, panel);
  return root;
}
