// The kanban of the new kitchen, drawn (app/src/vue/kitchen-board/kitchen-board.js, #4543): a card parked for the chef is red
// as on the old rail — drawn like `cardWait`, at the head of its column, its column marked `data-attend` and `data-actif`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { BoardCard, BoardEpic, KitchenBoard } from "../../src/board/kitchen-board.ts";
import { kitchenBoardGrid, epicLines, epicCounts } from "../../src/vue/kitchen-board/kitchen-board.js";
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
const highlight = { current: undefined as number | undefined };
const lines = epicLines(doc, epicBoard, epicGrid, epicGestures, highlight) as unknown as Fake;
const allCards = () => epicGrid.children.flatMap((col) => col.children.filter((one) => one.balise === "ol").flatMap((list) => list.children));
const counts = () => epicGrid.children.map((col) => (col.children[0] as Fake).children.at(-1)?.textContent);

test("one line per open epic: progress, counts, its PR and what changes, its TODO card", () => {
  assert.equal(lines.children.length, 2);
  const [pay, dark] = lines.children as [Fake, Fake];
  const said = texts(pay);
  for (const part of ["Pay by card", "1/4", "2 ready", "1 parked", "PR #90 open", "What changes for the user", "TODO card"]) assert.ok(said.includes(part), part);
  assert.ok(!texts(dark).includes("PR #"));
  assert.ok(!texts(dark).includes("TODO card"));
  const click = (line: Fake, label: string) => (line.children.find((one) => one.textContent === label) as Fake).click();
  click(pay, "What changes for the user");
  click(pay, "TODO card");
  assert.deepEqual(opened, ["pr 10", "card 10"]);
});

test("a child's card names its epic; one merged on the epic's branch is not released yet", () => {
  const byTicket = (n: number) => allCards().find((one) => one.dataset.ticket === String(n)) as Fake;
  assert.ok(texts(byTicket(11)).includes("epic · Pay by card"));
  assert.ok(texts(byTicket(14)).includes("not released yet"));
  assert.ok(!texts(byTicket(11)).includes("not released yet"));
  assert.ok(!texts(byTicket(1)).includes("epic"));
  assert.equal(byTicket(2).dataset.epic, undefined);
});

test("highlighting an epic hides no card and changes no count; a second click clears it", () => {
  const before = { cards: allCards().length, counts: counts(), hidden: allCards().filter((one) => one.hidden).length };
  const pay = lines.children[0] as Fake;
  const title = pay.children.find((one) => one.balise === "button") as Fake;
  title.click();
  const marked = allCards().filter((one) => "surligne" in one.dataset).map((one) => one.dataset.ticket);
  assert.deepEqual(marked.sort(), ["11", "12", "14"]);
  assert.equal(allCards().length, before.cards);
  assert.deepEqual(counts(), before.counts);
  assert.equal(allCards().filter((one) => one.hidden).length, before.hidden);
  assert.equal(pay.ariaPressed, "true");
  title.click();
  assert.equal(allCards().filter((one) => "surligne" in one.dataset).length, 0);
  assert.equal(pay.ariaPressed, "false");
  assert.deepEqual(counts(), before.counts);
});

test("with no open epic the board draws no line and no card names an epic", () => {
  const plain = kitchenBoardGrid(doc, board, epicGestures) as unknown as Fake;
  assert.equal(epicLines(doc, board, plain, epicGestures, { current: undefined }), undefined);
  assert.ok(!texts(plain).includes("epic"));
});

// #4835: what an epic's line says after its progress.
const epic = (extra: Partial<BoardEpic>): BoardEpic => ({ number: 1, title: "Epic: X", url: "u", children: 0, done: 0, backlog: 0, ready: 0, cooking: 0, pass: 0, parked: 0, left: [], pr: null, forTheChef: false, isParked: false, ...extra });
const lineOf = (one: BoardEpic) => texts((epicLines(doc, { columns: [], epics: [one] }, epicGrid, epicGestures, { current: undefined }) as unknown as Fake).children[0] as Fake);

test("an epic with a child in every state shows counters that add up with `done`, none of them zero", () => {
  const every = epic({ children: 12, done: 4, backlog: 2, ready: 3, cooking: 1, pass: 1, parked: 1 });
  const said = epicCounts(every);
  assert.equal(said, "2 in the backlog · 3 ready · 1 cooking · 1 in the pass · 1 parked");
  const sum = [...said.matchAll(/(\d+) /g)].reduce((total, one) => total + Number(one[1]), every.done);
  assert.equal(sum, every.children);
  assert.ok(!/\b0 /.test(said));
  assert.equal(epicCounts(epic({ children: 5, done: 3, ready: 2 })), "2 ready");
});

test("an epic waiting on a human and the ticket behind it reads `14/16 · 2 left: …`", () => {
  const stuck = epic({ children: 16, done: 14, backlog: 2, left: [{ ticket: 4748, why: "depends", on: 4747 }, { ticket: 4747, why: "human" }] });
  assert.equal(epicCounts(stuck), "2 left: #4747 needs a human, #4748 waits for #4747");
  const said = lineOf(stuck);
  assert.ok(said.includes("14/16"));
  assert.ok(said.includes("2 left: #4747 needs a human, #4748 waits for #4747"));
  const many = epic({ children: 9, done: 4, backlog: 5, left: [{ ticket: 1, why: "human" }, { ticket: 2, why: "human" }, { ticket: 3, why: "depends", on: 1 }, { ticket: 4, why: "depends", on: 2 }, { ticket: 5, why: "idle" }] });
  assert.equal(epicCounts(many), "5 left: 2 need a human, 2 wait for another ticket, 1 wait their turn");
});

test("an epic with no child never reads 0/0: `parked` when it is parked, else `not split yet`", () => {
  assert.equal(epicCounts(epic({ forTheChef: true })), "parked");
  assert.equal(epicCounts(epic({})), "not split yet");
  assert.ok(!lineOf(epic({})).includes("0/0"));
  assert.ok(lineOf(epic({})).includes("not split yet"));
});

test("a running epic keeps its counters even when something is left behind", () => {
  assert.equal(epicCounts(epic({ children: 6, done: 3, backlog: 1, cooking: 2, left: [{ ticket: 9, why: "human" }] })), "1 in the backlog · 2 cooking");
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
