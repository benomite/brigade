// The kanban of the new kitchen, drawn (app/src/vue/kitchen-board/kitchen-board.js, #4543, #5282): six columns with no color, each
// card in the size and the order the main process gave it, a click on a card's title opening its sheet.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { BoardCard, KitchenBoard } from "../../src/board/kitchen-board.ts";
import { kitchenBoardGrid } from "../../src/vue/kitchen-board/kitchen-board.js";
import { Fake } from "../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const card = (ticket: number, extra: Partial<BoardCard> = {}): BoardCard => ({ ticket, title: `Ticket ${ticket}`, url: `https://github.com/chef/x/issues/${ticket}`, tries: 0, pr: null, ...extra });
const sheets: number[] = [];
const questions: number[] = [];
const gestures = { openIssue: () => undefined, openPr: () => undefined, openCard: (one: BoardCard) => void sheets.push(one.ticket), showCard: (ticket: number) => void questions.push(ticket) };
const board: KitchenBoard = {
  columns: [
    { key: "backlog", title: "Backlog", cards: [card(1, { size: "small", waitsFor: [9] }), card(10, { size: "small", kind: "bug" }), card(11, { size: "small", kind: "need" }), card(12, { size: "small", kind: "information" }), card(13, { size: "small", kind: "idea" })] },
    { key: "ready", title: "Ready", cards: [card(2, { size: "medium", fact: { text: "Urgent" } })] },
    { key: "cooking", title: "Cooking", cards: [card(3, { size: "medium", fact: { text: "Last try, 3 of 3", yellow: true }, facts: [{ text: "last try · 3 of 3", yellow: true }] })] },
    { key: "pass", title: "Pass", cards: [] },
    // The main process puts the large card first, then the medium one, then the small one.
    { key: "parked", title: "Parked", cards: [card(6, { forTheChef: true, size: "large", action: "Answer", fact: { text: "Waits for you" } }), card(7, { size: "medium" }), card(5, { size: "small" })] },
    { key: "served", title: "Served", cards: [card(8, { size: "small" })] },
  ],
};
const grid = kitchenBoardGrid(doc, board, gestures) as unknown as Fake;
const column = (name: string) => grid.children.find((one) => one.dataset.colonne === name) as Fake;
const cardsOf = (name: string) => (column(name).children.find((one) => one.balise === "ol") as Fake).children;
const find = (one: Fake, balise: string, className: string): Fake | undefined => one.dessous(balise).find((made) => made.className.split(" ").includes(className));

test("six columns with no color, each counting every one of its cards", () => {
  assert.equal(grid.children.length, 6);
  for (const one of grid.children) {
    assert.equal(one.dataset.ton, undefined);
    assert.equal(one.dataset.attend, undefined);
    assert.equal(one.dataset.actif, undefined);
  }
  assert.equal(column("Parked").children[0]?.children.at(-1)?.textContent, "3");
  assert.equal(cardsOf("Parked").length, 3);
});

test("in a column the large card comes first, then the medium, then the small one, each with at most one key fact", () => {
  const sizes = cardsOf("Parked").map((one) => one.dataset.size);
  assert.deepEqual(sizes, ["large", "medium", "small"]);
  for (const one of cardsOf("Parked")) assert.ok(one.dessous("p").filter((line) => line.className === "board-card-line").length <= 1);
});

test("a large card has its action, which leads to the question; a medium or small card has none", () => {
  const [large, medium, small] = cardsOf("Parked") as [Fake, Fake, Fake];
  const action = find(large, "button", "board-card-action") as Fake;
  assert.equal(action.textContent, "Answer");
  action.click();
  assert.deepEqual(questions, [6]);
  assert.equal(find(medium, "button", "board-card-action"), undefined);
  assert.equal(find(small, "button", "board-card-action"), undefined);
});

test("a click on a card's title, a large one's included, opens its sheet", () => {
  for (const [name, ticket] of [["Parked", 6], ["Parked", 7], ["Parked", 5], ["Ready", 2]] as const) {
    const one = cardsOf(name).find((made) => made.dataset.ticket === String(ticket)) as Fake;
    (find(one, "button", "board-card-title") as Fake).click();
  }
  assert.deepEqual(sheets, [6, 7, 5, 2]);
});

test("`Last try` is yellow with a triangle and its words; a held card says `waits for #N` and nothing else", () => {
  const last = cardsOf("Cooking")[0] as Fake;
  const line = find(last, "span", "board-card-tag") as Fake;
  assert.ok("yellow" in line.dataset);
  assert.equal(line.textContent, "▲ last try · 3 of 3");
  const held = cardsOf("Backlog")[0] as Fake;
  assert.equal((find(held, "span", "board-card-tag") as Fake).textContent, "waits for #9");
  assert.ok(!held.textContent.includes("CI"));
});

// Epics (ticket 4827): one line per open epic above the columns, a child names its epic, a click highlights its cards.
const epicBoard: KitchenBoard = {
  columns: [
    { key: "backlog", title: "Backlog", cards: [card(1)] },
    { key: "ready", title: "Ready", cards: [card(11, { epic: 10, size: "medium" }), card(12, { epic: 10, size: "medium" })] },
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
const epicGestures = { openCard: () => undefined, openIssue: (t: number) => void opened.push(`issue ${t}`), openPr: (t: number) => void opened.push(`pr ${t}`), showCard: (t: number) => void opened.push(`card ${t}`) };
const texts = (one: Fake): string => (one.textContent ?? "") + one.children.map(texts).join(" ");
const epicGrid = kitchenBoardGrid(doc, epicBoard, epicGestures) as unknown as Fake;
const allCards = () => epicGrid.children.flatMap((col) => col.children.filter((one) => one.balise === "ol").flatMap((list) => list.children));

test("a child's card names its epic; Served has one subheading for what is not released yet", () => {
  const byTicket = (n: number) => allCards().find((one) => one.dataset.ticket === String(n)) as Fake;
  assert.ok(texts(byTicket(11)).includes("epic · Pay by card"));
  assert.ok(texts(epicGrid.children[5] as Fake).includes("Not released yet · 1"));
  assert.ok(!texts(byTicket(11)).includes("Not released yet"));
  assert.ok(!texts(epicGrid.children[1] as Fake).includes("Not released yet"));
  assert.ok(!texts(byTicket(1)).includes("epic"));
  assert.equal(byTicket(2).dataset.epic, undefined);
});

// The epic's name on a card: WCAG 2 contrast of at least 4.5:1 on the card's own paper.
const luminance = (color: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
test("the epic's name on a card has a contrast of at least 4.5:1 on the card's paper", () => {
  const VUE = join(import.meta.dirname, "../../src/vue");
  const tokens = readFileSync(join(VUE, "tokens.css"), "utf8");
  const token = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(tokens)?.[1] as string;
  const css = readFileSync(join(VUE, "components/card/card.css"), "utf8");
  const colorOf = (selector: string) => /color:\s*var\((--[a-z-]+)\)/.exec(css.slice(css.indexOf(`${selector} {`)))?.[1] as string;
  for (const [selector, paper] of [[".board-card[data-size=\"large\"] .board-card-line", "--human"], [".board-card[data-size=\"medium\"] .board-card-epic", "--surface-card"]] as const) {
    const [light, dark] = [luminance(token(paper)), luminance(token(colorOf(selector)))].sort((a, b) => b - a) as [number, number];
    assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, `${selector} on ${paper}`);
  }
});

test("a card shows its summary under a title that shows in full on hover, then its tags in one row (#5319)", () => {
  const doc2 = { createElement: (balise: string) => new Fake(balise) };
  const long = "Windows WSL trial: run the kitchen in a Linux box through the subsystem, then report";
  const board2: KitchenBoard = { columns: ["backlog", "ready", "cooking", "pass", "parked", "served"].map((key) => ({ key: key as never, title: key, cards: key === "ready" ? [card(2, { title: long, size: "medium", summary: "Try the kitchen on a Windows machine.", facts: [{ text: "2h in column" }, { text: "urgent" }] })] : [] })) };
  const made = ((kitchenBoardGrid(doc2, board2, gestures) as unknown as Fake).dessous("li")[0]) as Fake;
  assert.equal(find(made, "button", "board-card-title")?.textContent, long, "the title is whole in the page: the style cuts it, never the text");
  assert.match(find(made, "button", "board-card-title")?.title ?? "", new RegExp(`^${long}`));
  assert.equal(find(made, "p", "board-card-summary")?.textContent, "Try the kitchen on a Windows machine.");
  assert.deepEqual(made.dessous("span").filter((one) => one.className === "board-card-tag").map((one) => one.textContent), ["2h in column", "urgent"]);
});

test("the style: columns at least 206px wide, a title up to three lines (#5319)", async () => {
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../../src/vue/vue.css", import.meta.url), "utf8");
  // As many columns as fit at 206px share the row (#6434): the rail's @container rules lower their number under each width.
  assert.match(css, /grid-auto-columns: calc\(\(100% \+ var\(--pas-4\) - 6 \* var\(--pas-2\)\) \/ 6\);/);
  assert.match(css, /@container rail \(width < 1308px\) \{ #rail \.colonnes \{ grid-auto-columns: calc\(\(100% \+ var\(--pas-4\) - 5 \* var\(--pas-2\)\) \/ 5\); \} \}/);
  const card = readFileSync(new URL("../../src/vue/components/card/card.css", import.meta.url), "utf8");
  assert.match(/board-card\[data-size="medium"\] \.board-card-title,[^}]*-webkit-line-clamp: 3/.exec(card)?.[0] ?? "", /line-clamp: 3/);
});

test("a Backlog card opens with its kind: a mark with its own shape and a word; an idea is quiet, dashed and says `later` (#5321)", () => {
  const words = cardsOf("Backlog").map((one) => [one.dataset.kind, find(one, "div", "board-card-kind")?.children[1]?.textContent]);
  assert.deepEqual(words, [[undefined, undefined], ["bug", "Bug"], ["need", "Product need"], ["information", "Information"], ["idea", "Idea · later"]]);
  const css = readFileSync(join(import.meta.dirname, "../../src/vue/components/card/card.css"), "utf8");
  for (const kind of ["need", "information", "idea"]) assert.match(css, new RegExp(`\\.board-card\\[data-kind="${kind}"\\] \\.board-card-mark`), `${kind} has its own shape`);
  assert.match(css, /\.board-card\[data-kind="idea"\] \{\s*border-style: dashed/);
  assert.equal(cardsOf("Backlog").length, 5, "every ticket keeps a card");
  assert.equal(column("Backlog").children[0]?.children.at(-1)?.textContent, "5", "and is counted");
  assert.equal(cardsOf("Ready").filter((one) => one.dataset.kind !== undefined).length, 0, "no kind outside the Backlog");
});
