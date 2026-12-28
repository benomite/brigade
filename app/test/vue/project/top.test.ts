// The top of a project's page (#5283): the state line (main only when a reading says it, the last merge, the age of the reading,
// dimmed with its time when the reading failed), and the open epics in three counted groups. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { groupEpics, type EpicEntry, type StateLine } from "../../../src/board/epic-groups.ts";
import { boardOf } from "../../../src/board/kitchen-board.ts";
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
    held: [entry(epic(3, "Epic: Export", { cooking: 0 }), { reason: "#30 waits for #29" }), entry(epic(5, "Epic: Refunds", { children: 0, cooking: 0, onTheRail: true }), { reason: "will be split into tickets", holder: "manager" })],
    offTheRail: [epic(4, "Epic: Invoices", { children: 0 })],
  }, (ticket) => void opened.push(ticket)) as unknown as Fake;
  const groups = band.children;

  test("Moving, Waiting for a human, Held, Not on the rail, in this order, each counted", () => {
    assert.deepEqual(groups.map((group) => group.dessous("h3")[0]?.textContent), ["Moving (1)", "Waiting for a human (1)", "Held (2)", "Not on the rail (1)"]);
  });
  test("Moving shows a neutral bar and its cooks; Waiting what to do; Held what holds the rest, or that the manager will split it", () => {
    const [moving, waiting, held] = groups as [Fake, Fake, Fake];
    const bar = moving.dessous("progress")[0] as unknown as { value: number; max: number };
    assert.deepEqual([bar.value, bar.max], [1, 4]);
    assert.match(moving.textContent, /#1 Dark mode.*2 cooks at work/);
    assert.match(waiting.textContent, /#2 Pay by card.*Answer the question · #2/);
    assert.match(held.textContent, /#3 Export.*#30 waits for #29/);
    assert.match(held.textContent, /#5 Refunds.*will be split into tickets/);
    assert.doesNotMatch(held.textContent, /manager/i, "the manager is a mark, not a word");
    const [mark, ...others] = held.dessous("span").filter((one) => one.className === "role-mark");
    assert.equal(others.length, 0);
    assert.equal(mark?.dataset.role, "manager");
    assert.equal(mark?.ariaLabel, "Manager");
  });
  test("the manager's mark is on the same line as the reason, before it", () => {
    const line = groups[2]!.dessous("span").find((one) => one.className === "epopee-ligne" && one.textContent.includes("split"));
    assert.deepEqual(line?.children.map((one) => one.className), ["role-mark", "epopee-raison"]);
  });
  test("an epic not split and without fire says it is not on the rail and the gesture that puts it there, never that it waits to be split", () => {
    const off = groups[3]!;
    assert.match(off.textContent, /#4 Invoices.*Add the fire label on GitHub to put it on the rail; the manager then splits it into tickets\./);
    assert.doesNotMatch(band.textContent, /waits to be split/);
  });
  test("a group with no epic is not drawn, and with no open epic the band is empty: no line of zeros above the rail (#6435)", () => {
    const one = setTheEpicBand(doc, { moving: [], waiting: [], held: [entry(epic(3, "Epic: Export", { cooking: 0 }), { reason: "1 parked" })], offTheRail: [] }, () => {}) as unknown as Fake;
    assert.deepEqual(one.children.map((group) => group.dessous("h3")[0]?.textContent), ["Held (1)"]);
    const none = setTheEpicBand(doc, { moving: [], waiting: [], held: [], offTheRail: [] }, () => {}) as unknown as Fake;
    assert.equal(none.children.length, 0);
    assert.match(readFileSync(join(import.meta.dirname, "../../../src/vue/project/top/top.css"), "utf8"), /\.bande-epopees:empty \{ display: none; \}/);
  });
  test("a moving epic no cook works on says nothing of cooks: no \"0 cooks at work\" (#6435)", () => {
    const moving = setTheEpicBand(doc, { moving: [entry(epic(6, "Epic: Search", { cooking: 0, pass: 1 }))], waiting: [], held: [], offTheRail: [] }, () => {}) as unknown as Fake;
    const group = moving.children[0]!;
    assert.equal(group.dessous("progress").length, 1);
    assert.doesNotMatch(group.textContent, /cook/);
  });
  test("an epic's title opens it", () => {
    groups[0]!.dessous("button")[0]!.click();
    assert.deepEqual(opened, [1]);
  });
});

// #5634: six unsplit epics without `fire` and no parked ticket once read "PARKED (6)" above a kanban whose Parked said 0.
describe("the band and the kanban never count two things under one name", () => {
  const raw = (number: number, labels: string[], body = "") => ({ number, title: `Ticket ${number}`, html_url: `https://github.com/o/r/issues/${number}`, body, labels: labels.map((name) => ({ name })) });
  const issues = [
    ...[60, 61, 62, 63, 64, 65].map((n) => raw(n, ["product", "triage", "epic", "prio:2"])),
    raw(70, ["epic", "fire"]), raw(80, ["epic", "parked"]), raw(81, ["parked"], "Do it.\n\nEpic: #80"), raw(90, ["parked:chef"]), raw(91, ["fire"]),
  ];
  const board = boardOf({ issues, openPrs: [], closedPrs: [], now: NOW });
  const band = setTheEpicBand(doc, groupEpics(board), () => {}) as unknown as Fake;
  const counted = new Map(band.children.map((group) => /^(.*) \((\d+)\)$/.exec(group.dessous("h3")[0]?.textContent ?? "")!.slice(1)).map(([name, n]) => [name!.toLowerCase(), Number(n)]));

  test("a name shared by the band and a kanban column counts the same tickets; no band group is named Parked", () => {
    for (const column of board.columns) {
      const inBand = counted.get(column.title.toLowerCase());
      if (inBand !== undefined) assert.equal(inBand, column.cards.length, `the band's ${column.title} counts ${inBand}, the kanban's ${column.cards.length}: rename the band's group`);
    }
    assert.equal(counted.has("parked"), false);
    // The parked epic #80 is a card of Parked too (#5637): every parked ticket is counted there.
    assert.equal(board.columns.find((column) => column.key === "parked")?.cards.length, 3);
  });
  test("the six unsplit epics without fire are off the rail; the one with fire waits for the manager", () => {
    assert.equal(counted.get("not on the rail"), 6);
    assert.match(band.textContent, /#70 Ticket 70will be split into tickets/);
  });
});
