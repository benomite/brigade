// The project on a narrow screen (#5324): six tiles in a 3x2 grid, a tap showing a column's cards, large first.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { BoardCard, KitchenBoard } from "../../../src/board/kitchen-board.ts";
import { narrowBoard } from "../../../src/vue/project/narrow/narrow.js";
import { Fake } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const card = (ticket: number, size: BoardCard["size"]): BoardCard => ({ ticket, title: `Ticket ${ticket}`, url: `https://github.com/chef/x/issues/${ticket}`, tries: 0, pr: null, size });
const gestures = { openIssue: () => undefined, openPr: () => undefined, openCard: () => undefined, showCard: () => undefined };
const board: KitchenBoard = {
  columns: [
    { key: "backlog", title: "Backlog", cards: [card(1, "small")] },
    { key: "ready", title: "Ready", cards: [] },
    { key: "cooking", title: "Cooking", cards: [card(3, "medium")] },
    { key: "pass", title: "Pass", cards: [] },
    { key: "parked", title: "Parked", cards: [card(5, "small"), card(6, "large"), card(7, "medium")] },
    { key: "served", title: "Served", cards: [card(8, "small")] },
  ],
};
const chosen: string[] = [];
const root = narrowBoard(doc, board, gestures, { select: (key) => void chosen.push(key) }) as unknown as Fake;
const tiles = root.children[0] as Fake;
const panel = root.children[1] as Fake;
const tile = (name: string) => tiles.children.find((one) => one.dataset.colonne === name) as Fake;
const tickets = () => (panel.children[0] as Fake).children.map((one) => one.dataset.ticket);

test("six tiles with their counts, the column of the human's card shown first", () => {
  assert.equal(tiles.children.length, 6);
  assert.deepEqual(tiles.children.map((one) => `${one.children[1]?.textContent} ${one.children[2]?.textContent}`), ["Backlog 1", "Ready 0", "Cooking 1", "Pass 0", "Parked 3", "Served 1"]);
  assert.deepEqual(tickets(), ["6", "7", "5"]);
});

test("a tap shows the column's cards, and the selected tile says it without color", () => {
  tile("Cooking").click();
  assert.deepEqual(chosen, ["cooking"]);
  assert.deepEqual(tickets(), ["3"]);
  assert.equal(tile("Cooking").ariaSelected, "true");
  assert.equal(tile("Cooking").dataset.choisie, "");
  assert.equal(tile("Parked").ariaSelected, "false");
  assert.equal(tile("Parked").dataset.choisie, undefined);
  assert.equal(tile("Cooking").children[0]?.className, "coche");
  assert.equal(tile("Cooking").dataset.choisie, "");
  tile("Pass").click();
  assert.equal(panel.children[0]?.textContent, "no delivery waits for the pass");
});

test("a column chosen before is the one shown again", () => {
  const again = narrowBoard(doc, board, gestures, { selected: "backlog", select: () => undefined }) as unknown as Fake;
  assert.deepEqual(((again.children[1] as Fake).children[0] as Fake).children.map((one) => one.dataset.ticket), ["1"]);
});

test("the skin: three columns, a line (not a fill) for the selected tile, 44px targets, 15px text, only tokens", () => {
  const css = readFileSync(join(import.meta.dirname, "../../../src/vue/project/narrow/narrow.css"), "utf8");
  assert.match(css, /\.tuiles-de-colonnes \{[^}]*repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.tuile-de-colonne\[data-choisie\] \{\s*border-bottom-color: var\(--accent\);\s*\}/);
  assert.match(css, /min-height: 56px/);
  assert.match(css, /\.cartes-de-colonne :is\(\.board-card-title, \.board-card-number\) \{\s*min-height: 44px/);
  assert.match(css, /\.colonnes-etroites \{[^}]*font-size: var\(--taille-intertitre\)/);
  assert.doesNotMatch(css, /--(bandeau|trait-doux|texte|discret)\b/);
  assert.doesNotMatch(css, /:\s*#[0-9a-f]{3,8}\b/i);
  assert.doesNotMatch(css, /—[^*]*$/m.test(css) ? /^$/ : /—(?![^]*\*\/)/);
});
