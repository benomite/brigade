// The kanban of the new kitchen, drawn (app/src/vue/kitchen-board/kitchen-board.js, #4543): a card parked for the chef is red
// as on the old rail — drawn like `cardWait`, at the head of its column, its column marked `data-attend` and `data-actif`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { BoardCard, BoardEpic, KitchenBoard } from "../../src/board/kitchen-board.ts";
import { kitchenBoardGrid } from "../../src/vue/kitchen-board/kitchen-board.js";
import { Fake } from "../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const card = (ticket: number, extra: Partial<BoardCard> = {}): BoardCard => ({ ticket, title: `Ticket ${ticket}`, url: `https://github.com/chef/x/issues/${ticket}`, tries: 0, pr: null, ...extra });
const board: KitchenBoard = {
  columns: [
    { key: "backlog", title: "Backlog", cards: [card(1)] },
    { key: "ready", title: "Ready", cards: [] },
    { key: "cooking", title: "Cooking", cards: [] },
    { key: "pass", title: "Pass", cards: [] },
    // #5 only `parked` comes first, #6 `parked:chef` after it: the red one must come to the head.
    { key: "parked", title: "Parked", cards: [card(5), card(6, { forTheChef: true })] },
    { key: "served", title: "Served", cards: [] },
  ],
};
const grid = kitchenBoardGrid(doc, board, { openIssue: () => undefined, openPr: () => undefined }) as unknown as Fake;
const column = (name: string) => grid.children.find((one) => one.dataset.colonne === name) as Fake;
const cardsOf = (name: string) => (column(name).children.find((one) => one.balise === "ol") as Fake).children;

test("a card labelled `parked:chef` is red, at the head of its column; a card only `parked` is not", () => {
  const [first, second] = cardsOf("Parked") as [Fake, Fake];
  assert.equal(first.dataset.ticket, "6");
  assert.equal(first.dataset.carte, "attente");
  assert.equal(second.dataset.ticket, "5");
  assert.equal(second.dataset.carte, undefined);
  assert.equal(cardsOf("Backlog")[0]?.dataset.carte, undefined);
});

test("its column is marked like the old rail's (`data-attend`, `data-actif`); the others are not", () => {
  assert.ok("attend" in column("Parked").dataset);
  assert.ok("actif" in column("Parked").dataset);
  for (const name of ["Backlog", "Ready", "Cooking", "Pass", "Served"]) {
    assert.ok(!("attend" in column(name).dataset), name);
    assert.ok(!("actif" in column(name).dataset), name);
  }
});

// Epics (ticket 4827): one line per open epic above the columns, a child names its epic, a click highlights its cards.
const epicBoard: KitchenBoard = {
  columns: [
    { key: "backlog", title: "Backlog", cards: [card(1)] },
    { key: "ready", title: "Ready", cards: [card(11, { epic: 10 }), card(12, { epic: 10 })] },
    { key: "cooking", title: "Cooking", cards: [card(13, { epic: 20 })] },
    { key: "pass", title: "Pass", cards: [] },
    { key: "parked", title: "Parked", cards: [card(10, { forTheChef: true })] },
    { key: "served", title: "Served", cards: [card(14, { epic: 10, notReleased: true }), card(2)] },
  ],
  epics: [
    { number: 10, title: "Epic: Pay by card", url: "u10", children: 4, done: 1, backlog: 0, ready: 2, cooking: 0, pass: 0, parked: 1, left: [{ ticket: 15, why: "parked" }], pr: { number: 90, url: "p90" }, forTheChef: true, isParked: true },
    { number: 20, title: "Epic: Dark mode", url: "u20", children: 2, done: 0, backlog: 0, ready: 0, cooking: 1, pass: 0, parked: 0, left: [], pr: null, forTheChef: false, isParked: false },
  ],
};
const opened: string[] = [];
const epicGestures = { openIssue: (t: number) => void opened.push(`issue ${t}`), openPr: (t: number) => void opened.push(`pr ${t}`), showCard: (t: number) => void opened.push(`card ${t}`) };
const texts = (one: Fake): string => (one.textContent ?? "") + one.children.map(texts).join(" ");
const epicGrid = kitchenBoardGrid(doc, epicBoard, epicGestures) as unknown as Fake;
const allCards = () => epicGrid.children.flatMap((col) => col.children.filter((one) => one.balise === "ol").flatMap((list) => list.children));

test("a child's card names its epic; one merged on the epic's branch is not released yet", () => {
  const byTicket = (n: number) => allCards().find((one) => one.dataset.ticket === String(n)) as Fake;
  assert.ok(texts(byTicket(11)).includes("epic · Pay by card"));
  assert.ok(texts(byTicket(14)).includes("not released yet"));
  assert.ok(!texts(byTicket(11)).includes("not released yet"));
  assert.ok(!texts(byTicket(1)).includes("epic"));
  assert.equal(byTicket(2).dataset.epic, undefined);
});

// The epic's name on a card is read on the cream slip: WCAG 2 contrast of at least 4.5:1.
const luminance = (color: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
test("the epic's name on a card has a contrast of at least 4.5:1 on the card's paper", () => {
  const VUE = join(import.meta.dirname, "../../src/vue");
  const tokens = readFileSync(join(VUE, "tokens.css"), "utf8");
  const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(tokens)?.[1] as string;
  const css = readFileSync(join(VUE, "vue.css"), "utf8");
  const rule = /([^{}]*#rail \.epopee-de-carte[^{}]*)\{([^}]*)\}/.exec(css);
  assert.ok(rule !== null, "a rule names the epic on a card");
  const color = /color:\s*var\((--[a-z-]+)\)/.exec(rule[2] as string)?.[1] as string;
  const [light, dark] = [luminance(token("--bon")), luminance(token(color))].sort((a, b) => b - a) as [number, number];
  assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, `${color} on --bon`);
  assert.ok(!rule[1]?.includes(".epopee-comptes"), "not shared with the dark line's grey");
});
