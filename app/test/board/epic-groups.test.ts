import assert from "node:assert/strict";
import { test } from "node:test";
import { groupEpics, stateLine, type StateLine } from "../../src/board/epic-groups.ts";
import { holdFacts } from "../../src/facts.ts";
import type { BoardCard, BoardColumnKey, BoardEpic, KitchenBoard } from "../../src/board/kitchen-board.ts";

const epic = (number: number, over: Partial<BoardEpic> = {}): BoardEpic => ({ number, title: `Epic ${number}`, url: "", children: 4, done: 1, backlog: 0, ready: 0, cooking: 0, pass: 0, parked: 0, left: [], pr: null, forTheChef: false, isParked: false, ...over });
const card = (ticket: number, over: Partial<BoardCard> = {}): BoardCard => ({ ticket, title: `Ticket ${ticket}`, url: "", tries: 0, pr: null, ...over });
const board = (epics: BoardEpic[], cards: Partial<Record<BoardColumnKey, BoardCard[]>> = {}): KitchenBoard => ({
  epics,
  columns: (["backlog", "ready", "cooking", "pass", "parked", "served"] as const).map((key) => ({ key, title: key, cards: cards[key] ?? [] })),
});
const numbers = (list: { epic: BoardEpic }[]) => list.map((one) => one.epic.number);

test("moving: cooking, at the pass, ready and free, or its own final PR open; with its cooks", () => {
  const g = groupEpics(board([epic(1, { cooking: 2 }), epic(2, { pass: 1 }), epic(3, { ready: 1 }), epic(4, { pr: { number: 40, url: "" } })], { ready: [card(30, { epic: 3 })] }));
  assert.deepEqual(numbers(g.moving), [1, 2, 3, 4]);
  assert.equal(g.moving[0]!.cooks, 2);
  assert.equal(g.moving[0]!.epic.done, 1);
  assert.equal(g.moving[0]!.epic.children, 4);
});

test("a ready child that a ticket holds is not moving", () => {
  const g = groupEpics(board([epic(3, { ready: 1, left: [] })], { ready: [card(30, { epic: 3, waitsFor: [9] })] }));
  assert.deepEqual(numbers(g.moving), []);
  assert.deepEqual(numbers(g.held), [3]);
});

test("moving and waiting at once stays moving, with the mark and what to do", () => {
  const g = groupEpics(board([epic(1, { cooking: 1, left: [{ ticket: 7, why: "human" }] })], { backlog: [card(7, { title: "Try it on Windows with WSL", epic: 1 })] }));
  assert.deepEqual(numbers(g.moving), [1]);
  assert.equal(g.moving[0]!.humanToo, true);
  assert.equal(g.moving[0]!.todo, "Try it on Windows with WSL · #7");
  assert.deepEqual(g.waiting, []);
});

test("waiting for a human: a child that needs one, the chef's merge, the chef's answer", () => {
  const g = groupEpics(board([epic(1, { left: [{ ticket: 7, why: "human" }] }), epic(2, { forTheChef: true, pr: { number: 22, url: "" } }), epic(3, { forTheChef: true, children: 0, done: 0 })], { backlog: [card(7, { title: "Try it", epic: 1 })] }));
  assert.deepEqual(g.waiting.map((one) => one.todo), ["Try it · #7", "Review and merge · #22", "Answer the question · #3"]);
  assert.deepEqual(g.moving, []);
});

test("held with nothing for the chef: with the reason, `parked` only for an epic that carries the label", () => {
  const g = groupEpics(board([epic(1, { isParked: true }), epic(2, { left: [{ ticket: 8, why: "depends", on: 5 }, { ticket: 9, why: "idle" }] })]));
  assert.deepEqual(g.held.map((one) => one.reason), ["parked", "waits for #5 · 1 not ready"]);
});

test("a held epic's reason says what holds it in one line, never each child the rail already shows (#6435)", () => {
  const left = [{ ticket: 8, why: "depends", on: 5 }, { ticket: 9, why: "depends", on: 5 }, { ticket: 10, why: "depends", on: 8 }, { ticket: 11, why: "parked" }, { ticket: 12, why: "idle" }, { ticket: 13, why: "idle" }] as const;
  const g = groupEpics(board([epic(2, { left: [...left] }), epic(3, { left: [{ ticket: 14, why: "parked" }] })]));
  assert.deepEqual(g.held.map((one) => one.reason), ["waits for #5, #8 · 1 parked · 2 not ready", "1 parked"]);
});

test("an epic not split yet: on the rail (`fire`), the manager will split it; without `fire`, it is off the rail (#5634)", () => {
  const g = groupEpics(board([epic(5, { children: 0, done: 0 }), epic(6, { children: 0, done: 0, onTheRail: true }), epic(7, { children: 0, done: 0, isParked: true }), epic(4, { isParked: true }), epic(3, { forTheChef: true }), epic(2, { cooking: 1 })]));
  assert.deepEqual(g.offTheRail.map((one) => one.number), [5]);
  assert.deepEqual(g.held.map((one) => [one.epic.number, one.reason]), [[6, "will be split into tickets"], [7, "parked"], [4, "parked"]]);
  assert.deepEqual([numbers(g.moving), numbers(g.waiting)], [[2], [3]]);
  assert.deepEqual(Object.keys(g), ["moving", "waiting", "held", "offTheRail"]);
});

test("an epic not split yet that waits on another epic of its group is held, saying which, with or without `fire` (#6327)", () => {
  const g = groupEpics(board([epic(57, { cooking: 1 }), epic(133, { children: 0, done: 0, waitsOn: 57 }), epic(135, { children: 0, done: 0, onTheRail: true, waitsOn: 57 }), epic(136, { children: 0, done: 0 })]));
  assert.deepEqual(g.held.map((one) => [one.epic.number, one.reason, one.holder]), [[133, "waits for epic #57", undefined], [135, "waits for epic #57", undefined]]);
  assert.deepEqual(g.offTheRail.map((one) => one.number), [136]);
});

const now = Date.UTC(2026, 11, 4, 10);
const live = board([], { cooking: [card(1), card(2)], served: [card(10, { mergedAt: now - 7200_000 }), card(11, { mergedAt: now - 600_000 })] });

test("the state line: cooks at work, the last merge, the time of the reading, and main only when a reading says it", () => {
  const line = stateLine(live, now, false);
  assert.deepEqual([line.cooks, line.lastMerge, line.readAt, line.stale, line.unread], [2, { ticket: 11, at: now - 600_000 }, now, false, false]);
  assert.equal(line.main, undefined);
  assert.equal(stateLine(live, now, false, null).main, undefined);
  assert.equal(stateLine(live, now, false, "red").main, "red");
});

test("a failed reading keeps the last state with its time, stale; with no earlier reading, it could not be read", () => {
  const kept = stateLine(live, now - 300_000, true);
  assert.deepEqual([kept.cooks, kept.readAt, kept.stale, kept.unread], [2, now - 300_000, true, false]);
  const none = stateLine(null, null, true);
  assert.deepEqual([none.unread, none.cooks, none.lastMerge, none.readAt], [true, 0, null, null]);
});

test("the view gets the groups and the state line, with main's reading only when the reading carries one (#5283)", () => {
  const facts = JSON.stringify({ etat: "ouverte", lu: "2026-12-01T12:00:00Z", compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 }, kitchenBoard: live });
  const drawn = (more: object) => holdFacts().recevoir({ projet: "p", demande: 0, a: "2026-12-01T12:00:00Z", sorties: [{ commande: "facts", texte: facts }], ...more } as never);
  const top = (more: object) => (drawn(more) as unknown as { tableau: { haut?: { epics: unknown; ligne: StateLine } } }).tableau.haut;
  assert.equal(top({ mainVerte: { etat: "green", luLe: "2026-12-01T12:00:00Z" } })?.ligne.main, "green");
  assert.equal(top({})?.ligne.main, undefined);
  assert.equal(top({ mainVerte: { etat: null, luLe: "2026-12-01T12:00:00Z" } })?.ligne.main, undefined);
  assert.equal(top({})?.ligne.cooks, 2);
});
