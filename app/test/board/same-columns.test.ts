// Every view of a project shows the same six columns, in the same order, with the same names; on opening, the row starts at
// its first column, whole; too narrow for the six, it names the columns it hides and brings them in view (#6434).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { boardOf, type BoardCard, type KitchenBoard } from "../../src/board/kitchen-board.ts";
import { lineOfHiddenColumns, hiddenColumns } from "../../src/vue/kitchen-board/hidden-columns.js";
import { kitchenBoardGrid } from "../../src/vue/kitchen-board/kitchen-board.js";
import { narrowBoard } from "../../src/vue/project/narrow/narrow.js";
import { holdTheRail } from "../../src/vue/rail/set-the-rail.js";
import { Fake } from "../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const gestures = { openIssue: () => undefined, openPr: () => undefined, openCard: () => undefined, showCard: () => undefined };
const card = (ticket: number, extra: Partial<BoardCard> = {}): BoardCard => ({ ticket, title: `Ticket ${ticket}`, url: `https://github.com/chef/x/issues/${ticket}`, tries: 0, pr: null, ...extra });
// The columns the main process reads from GitHub: their names and their order are the ones every view shows.
const SIX = boardOf({ issues: [], openPrs: [], closedPrs: [], now: 0 }).columns.map(({ title }) => title);

// A board as an older reading or a hand-made one gives it: another name for the pass, columns missing, another order.
const odd: KitchenBoard = {
  columns: [
    { key: "served", title: "Served", cards: [card(8)] },
    { key: "pass", title: "At the pass", cards: [card(3)] },
    { key: "cooking", title: "Cooking", cards: [card(2)] },
    { key: "parked", title: "Parked", cards: [card(6, { size: "large", action: "Answer", forTheChef: true })] },
  ],
};

test("the board and the narrow tiles show the six columns of the main process, in its order, under its names, whatever the board says", () => {
  assert.deepEqual(SIX, ["Backlog", "Ready", "Cooking", "Pass", "Parked", "Served"]);
  const grid = kitchenBoardGrid(doc, odd, gestures) as unknown as Fake;
  assert.deepEqual(grid.children.map((one) => (one as Fake).dataset.colonne), SIX);
  assert.deepEqual(grid.children.map((one) => (one as Fake).children[0]?.children[0]?.textContent), SIX);
  const pass = grid.children[3] as Fake;
  assert.equal(pass.children[0]?.children[1]?.textContent, "1", "a column keeps its cards under its own name");
  assert.equal((grid.children[0] as Fake).children[1]?.textContent, "no ticket in the backlog", "a column the board lacks is drawn empty");
  const narrow = narrowBoard(doc, odd, gestures, { select: () => undefined }) as unknown as Fake;
  const tiles = (narrow.children[0] as Fake).children as Fake[];
  assert.deepEqual(tiles.map((one) => one.dataset.colonne), SIX);
  assert.deepEqual(tiles.map((one) => one.children[1]?.textContent), SIX);
  assert.ok("choisie" in (tiles[4] as Fake).dataset, "the narrow view still opens on the column where a human must act");
});

test("a column is hidden when it is not wholly inside the row, before it or after it", () => {
  const row = { left: 0, right: 1000 };
  const at = (title: string, left: number) => ({ title, left, right: left + 240 });
  assert.deepEqual(hiddenColumns(row, [at("Backlog", -248), at("Ready", 8), at("Cooking", 256), at("Pass", 504), at("Parked", 752), at("Served", 1000)]), { before: ["Backlog"], after: ["Served"] });
  assert.deepEqual(hiddenColumns(row, [at("Backlog", 16), at("Ready", 264), at("Cooking", 512), at("Pass", 760.4)]), { before: [], after: [] }, "half a pixel is rounding, not a cut");
  assert.deepEqual(hiddenColumns(row, [at("Backlog", 16), at("Ready", 264), at("Cooking", 512), at("Pass", 761)]), { before: [], after: ["Pass"] }, "a column cut at the edge is hidden, never shown cut");
});

// A row as the browser lays it: each column 240px wide, 8px apart, from 16px, moved by the row's scroll.
function laidRow(width: number) {
  const grid = kitchenBoardGrid(doc, odd, gestures) as unknown as Fake & { scrollLeft: number; clientWidth: number; scrollBy(to: { left: number }): void };
  const listens: (() => void)[] = [];
  Object.assign(grid, {
    scrollLeft: 0,
    clientWidth: width,
    addEventListener: (type: string, one: () => void) => void (type === "scroll" && listens.push(one)),
    scrollBy: ({ left }: { left: number }) => {
      grid.scrollLeft = Math.max(0, grid.scrollLeft + left);
      for (const one of listens) one();
    },
    getBoundingClientRect: () => ({ left: 0, right: width }),
  });
  grid.children.forEach((column, rank) => Object.assign(column, { getBoundingClientRect: () => ({ left: 16 + rank * 248 - grid.scrollLeft, right: 16 + rank * 248 + 240 - grid.scrollLeft }) }));
  return grid;
}

test("too narrow for the six, the line above the row names the hidden columns on each side, and a click brings them in view", () => {
  const grid = laidRow(1008);
  const { line, follow } = lineOfHiddenColumns(doc, grid) as unknown as { line: Fake; follow(): void };
  follow();
  const [before, after] = line.children as [Fake, Fake];
  assert.equal(line.hidden, false);
  assert.equal(before.hidden, true);
  assert.equal(after.hidden, false);
  assert.equal(after.textContent, "2 more columns: Parked, Served ›");
  after.click();
  assert.equal(grid.scrollLeft, 1008);
  assert.equal(before.hidden, false);
  assert.equal(before.textContent, "‹ 4 more columns: Backlog, Ready, Cooking, Pass");
  before.click();
  assert.equal(grid.scrollLeft, 0);
  assert.equal(before.hidden, true);
});

test("wide enough for the six, the row says nothing more", () => {
  const grid = laidRow(1520);
  const { line, follow } = lineOfHiddenColumns(doc, grid) as unknown as { line: Fake; follow(): void };
  follow();
  assert.equal(line.hidden, true);
});

test("on opening a project, the row is not scrolled to the column of a large card: the first column is whole, at the left", () => {
  const rail = new Fake("div");
  const document = { createElement: (tag: string) => Object.assign(new Fake(tag), { scrollLeft: 0, scrollTop: 0 }), activeElement: null };
  const held = new Map<string, unknown>([["p", { tableau: { rail: { colonnes: [] }, kitchenBoard: odd }, a: 0 }]]);
  const env = {
    document, rail, tokensBand: { lire: () => undefined, element: new Fake("section") }, tabOf: () => "rail", RAIL: "rail", heldOnes: held, outsideLines: new Map(), stale: new Map(), waitsOfRail: new Map(),
    alertOfKitchen: Object.assign(new Fake("div"), { hidden: true }), block: (tag: string, text: string) => Object.assign(new Fake(tag), { textContent: text }), button: () => new Fake("button"),
    itselfLit: () => true, markRead: () => undefined, closeCard: () => undefined, openOne: () => undefined, phoneSeen: () => undefined, setCooking: () => undefined,
    renderCardOfOthers: () => new Fake("li"), readOnlyOf: () => undefined, unfoldsOf: () => new Set(), foldsOfTodo: new Map(), followBoardCard: () => undefined, freshness: () => [], signStale: () => [],
    opinionOfRepository: () => undefined, setTheCardsResolved: () => [], othersUnfolded: new Set(), draftsOfLooks: new Map(),
    readTheFacts: () => undefined, narrow: () => false, panelAFicher: () => true, brigade: {}, answersHeld: { answers: new Map(), drafts: new Map(), questions: new Map() }, requestOfDirection: () => undefined, askDirection: () => undefined, playOf: () => undefined,
  };
  // Every column is laid 248px after the one before it, as the browser does.
  const measure = Fake.prototype.getBoundingClientRect;
  Fake.prototype.getBoundingClientRect = function (this: Fake) {
    const rank = this.parentElement?.children.indexOf(this) ?? 0;
    return this.dataset.colonne === undefined ? { left: 0, top: 0, width: 1008, height: 600 } : { left: 16 + rank * 248, top: 0, width: 240, height: 600 };
  };
  try {
    const { setTheRail } = holdTheRail(env as never);
    setTheRail({ nom: "p" } as never);
    const grid = rail.children.find((one) => (one as Fake).className?.includes("kanban-de-la-cuisine")) as Fake & { scrollLeft: number };
    assert.ok(grid !== undefined, "the board is drawn");
    assert.equal(grid.scrollLeft, 0);
    const line = rail.children[rail.children.indexOf(grid) - 1] as Fake;
    assert.equal(line.className, "colonnes-cachees", "the line of hidden columns sits right above the row");
  } finally {
    Fake.prototype.getBoundingClientRect = measure;
  }
});

test("the skin shows whole columns only: as many as fit at 206px, sharing the row, the scroll stopping at a column's start", () => {
  const css = readFileSync(join(import.meta.dirname, "../../src/vue/vue.css"), "utf8");
  assert.match(css, /#rail \{ container: rail \/ inline-size;/);
  assert.match(css, /scroll-snap-type: x mandatory;/);
  assert.match(css, /#rail \.colonne \{ scroll-snap-align: start;/);
  // n, the columns of 206px at least that fit in the rail (100cqw less two margins of 16px, n − 1 gaps of 8px), from 1 to 6, share
  // the row's width so that the next one starts right at its edge: (100% + 16px) / n − 8px each.
  assert.match(css, /grid-auto-columns: calc\(\(100% \+ var\(--pas-4\)\) \/ clamp\(1, round\(down, \(100cqw - 2 \* var\(--pas-4\) \+ var\(--pas-2\)\) \/ \(206px \+ var\(--pas-2\)\), 1\), 6\) - var\(--pas-2\)\);/);
  const shown = (rail: number) => Math.min(6, Math.max(1, Math.floor((rail - 32 + 8) / (206 + 8))));
  for (const rail of [400, 1000, 1016, 1376]) {
    const n = shown(rail);
    const width = (rail - 32 + 16) / n - 8;
    assert.ok(width >= 206 || n === 1, `${rail}px: ${n} columns of ${width}px`);
    assert.equal(16 + n * (width + 8), rail, `${rail}px: the column after the last one shown starts at the row's edge`);
  }
});
