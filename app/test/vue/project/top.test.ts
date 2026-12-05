// The top of a project's page (#5283): the state line (main only when a reading says it, the last merge, the age of the reading,
// dimmed with its time when the reading failed), and the open epics in three counted groups. Fictional data.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EpicEntry, StateLine } from "../../../src/board/epic-groups.ts";
import { setTheEpicBand, setTheStateLine } from "../../../src/vue/project/top/top.js";
import { Fake } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const NOW = Date.parse("2026-12-01T12:00:00Z");
const line = (more: Partial<StateLine> = {}): StateLine => ({ cooks: 3, lastMerge: { ticket: 41, at: NOW - 600_000 }, readAt: NOW - 120_000, stale: false, unread: false, ...more });
const said = (state: StateLine | undefined, dim = false) => (setTheStateLine(doc, state, { now: NOW, dim }) as unknown as Fake).textContent;

describe("the state line", () => {
  test("cooks, main only for the reading that says it, the last merge and the age of the reading", () => {
    assert.equal(said(line({ main: "green" })), "3 cooks at work. Main is green. Last merge #41, 10 min ago. Read 2 min ago.");
    assert.match(said(line({ main: "checking" })), /^3 cooks at work\. Main is being checked\. /);
    assert.match(said(line({ main: "red", cooks: 1 })), /^1 cook at work\. Main is red\. /);
    assert.doesNotMatch(said(line()), /Main/);
    assert.equal(said(line({ cooks: 0, lastMerge: null })), "No cook at work. Read 2 min ago.");
  });
  test("a failed reading keeps the last state dimmed with its time; with no earlier reading, the project could not be read", () => {
    const element = setTheStateLine(doc, line({ main: "green", stale: true }), { now: NOW, dim: true }) as unknown as Fake;
    assert.match(element.textContent, /Main is green\..* Last read at \d{1,2}:\d\d (AM|PM)\.$/);
    assert.equal("attenuee" in element.dataset, true);
    assert.equal("attenuee" in (setTheStateLine(doc, line(), { now: NOW, dim: false }) as unknown as Fake).dataset, false);
    assert.equal(said(undefined), "This project could not be read.");
    assert.equal(said({ cooks: 0, lastMerge: null, readAt: null, stale: false, unread: true }), "This project could not be read.");
  });
});

const epic = (number: number, title: string, more: Partial<EpicEntry["epic"]> = {}) => ({ number, title, url: "", children: 4, done: 1, backlog: 0, ready: 0, cooking: 2, pass: 0, parked: 0, left: [], pr: null, forTheChef: false, isParked: false, ...more });
const entry = (one: ReturnType<typeof epic>, more: Partial<EpicEntry> = {}): EpicEntry => ({ epic: one, cooks: one.cooking, humanToo: false, ...more });

describe("the open epics", () => {
  const opened: number[] = [];
  const band = setTheEpicBand(doc, {
    moving: [entry(epic(1, "Epic: Dark mode"))],
    waiting: [entry(epic(2, "Epic: Pay by card", { cooking: 0 }), { todo: "Answer the question · #2" })],
    parked: [entry(epic(3, "Epic: Export", { cooking: 0 }), { reason: "#30 waits for #29" })],
    notSplit: [epic(4, "Epic: Invoices", { children: 0 })],
  }, (ticket) => void opened.push(ticket)) as unknown as Fake;
  const groups = band.children;

  test("Moving, Waiting for a human, Parked, in this order, each counted", () => {
    assert.deepEqual(groups.map((group) => group.dessous("h3")[0]?.textContent), ["Moving (1)", "Waiting for a human (1)", "Parked (2)"]);
  });
  test("Moving shows a neutral bar and its cooks; Waiting what to do; Parked what holds the rest", () => {
    const [moving, waiting, parked] = groups as [Fake, Fake, Fake];
    const bar = moving.dessous("progress")[0] as unknown as { value: number; max: number };
    assert.deepEqual([bar.value, bar.max], [1, 4]);
    assert.match(moving.textContent, /#1 Dark mode.*2 cooks at work/);
    assert.match(waiting.textContent, /#2 Pay by card.*Answer the question · #2/);
    assert.match(parked.textContent, /#3 Export.*#30 waits for #29/);
    assert.match(parked.textContent, /#4 Invoices.*waits to be split into tickets/);
  });
  test("an epic's title opens it", () => {
    groups[0]!.dessous("button")[0]!.click();
    assert.deepEqual(opened, [1]);
  });
});
