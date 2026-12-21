// A ready or backlog card the kitchen holds back says which open tickets it waits for (#4837): one rule with the kitchen
// (runtime/src/shared/dependencies.ts), and no read added per card.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boardOf, readKitchenBoard, type BoardCard, type KitchenBoard } from "../../src/board/kitchen-board.ts";
import type { AnswerGitHub, CallGitHub } from "../../src/account/board/client.ts";
import { readState } from "../../../runtime/src/ticket-store/github/github.ts";
import { kitchenBoardGrid } from "../../src/vue/kitchen-board/kitchen-board.js";
import { Fake } from "../helpers/false-vue.ts";

const REPOSITORY = "chef/neuve";
const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
const issue = (number: number, labels: string[], body = "", extra: object = {}) => ({ number, title: `Ticket ${number}`, html_url: `https://github.com/${REPOSITORY}/issues/${number}`, body, updated_at: "2026-11-29T10:00:00Z", labels: labels.map((name) => ({ name })), ...extra });
const cardOf = (board: KitchenBoard, ticket: number): BoardCard => board.columns.flatMap((column) => column.cards).find((one) => one.ticket === ticket) as BoardCard;
const sizes = (board: KitchenBoard) => board.columns.map((column) => column.cards.length);

test("a ready card that waits for an open ticket names it; once that ticket is closed the line is gone; the counts do not change", () => {
  const waiting = issue(2, ["fire"], "Do it.\n\nDepends on #1");
  const before = boardOf({ issues: [issue(1, []), waiting], openPrs: [], closedPrs: [], now: NOW });
  assert.deepEqual(cardOf(before, 2).waitsFor, [1]);
  assert.equal(cardOf(before, 1).waitsFor, undefined);
  const after = boardOf({ issues: [waiting], openPrs: [], closedPrs: [], now: NOW });
  assert.equal(cardOf(after, 2).waitsFor, undefined);
  assert.equal(before.columns[1]?.cards.length, 0, "a card that waits is never in Ready");
  assert.equal(cardOf(before, 2) === before.columns[0]?.cards.find((one) => one.ticket === 2), true, "it sits in the backlog, with its waits");
  assert.equal(after.columns[1]?.cards.length, 1, "once #1 is closed it is Ready");
});

test("a card never waits for the epic it belongs to", () => {
  const board = boardOf({ issues: [issue(9, ["epic"]), issue(2, ["fire"], "Do it.\n\nDepends on #9 (noted by its cook).\n\nEpic: #9")], openPrs: [], closedPrs: [], now: NOW });
  assert.equal(cardOf(board, 2).waitsFor, undefined);
  assert.equal(board.columns[1]?.cards.some((one) => one.ticket === 2), true);
});

test("GitHub's `blocked by` links count, a closed one is not shown, a cooking card says nothing", () => {
  const issues = [issue(1, []), issue(2, ["fire"]), issue(3, ["fire"]), issue(4, ["fire", "taken"], "Depends on #1")];
  const board = boardOf({ issues, openPrs: [], closedPrs: [], now: NOW, blockedBy: new Map([[2, [1]], [3, []]]) });
  assert.deepEqual(cardOf(board, 2).waitsFor, [1]);
  assert.equal(cardOf(board, 3).waitsFor, undefined);
  assert.equal(cardOf(board, 4).waitsFor, undefined);
});

test("a delivery in Pass held by the repair of its proof tool says it waits for that ticket, by its number, and stays in Pass; neither card asks the chef (#6127)", async () => {
  const call: CallGitHub = async (path) => {
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok([issue(5, ["fire", "prio:0", "proof-repair"]), issue(7, ["in-pass"], "", { issue_dependencies_summary: { blocked_by: 1, total_blocked_by: 1 } })]);
    if (/\/issues\/7\/dependencies\/blocked_by/.test(path)) return ok([{ number: 5, state: "open" }]);
    if (/\/pulls\?state=/.test(path) || /\/timeline/.test(path)) return ok([]);
    return { status: 404, data: {} };
  };
  const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW, kept: new Map() });
  assert.deepEqual(cardOf(board, 7).waitsFor, [5]);
  assert.equal(board.columns.find((column) => column.key === "pass")?.cards.some((one) => one.ticket === 7), true);
  assert.deepEqual([cardOf(board, 5).action, cardOf(board, 7).action, cardOf(board, 5).forTheChef, cardOf(board, 7).forTheChef], [undefined, undefined, undefined, undefined]);
});

// The kitchen's reading of the same bodies and links (GraphQL), then what it holds back: its `dependsOn` among the open tickets.
const BODIES = [
  "Depends on #1",
  "Part of #9. Blocked by #1 and #3: take it once both are merged.",
  "It reads `Blocked by #1` as a dependency.",
  "Example:\n```\nDepends on #1\n```\nDone.",
  "> Depends on #1",
  "- After #3, #99\nText",
  "Epic: #1\nCloses #3",
  "",
];
test("the app and the kitchen give the same answer on the same bodies and links", async () => {
  for (const [rank, body] of BODIES.entries()) {
    for (const links of [[], [3], [1, 99]]) {
      const ticket = 10 + rank;
      const open = [issue(1, []), issue(3, []), issue(ticket, ["fire"], body)];
      const gh = async () => JSON.stringify({ data: { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: open.map((one) => ({ number: one.number, title: one.title, body: one.body, authorAssociation: "OWNER", labels: { nodes: one.labels }, blockedBy: { nodes: one.number === ticket ? [...links.map((number) => ({ number, state: "OPEN" })), { number: 98, state: "CLOSED" }] : [] } })) }, pullRequests: { nodes: [] }, refs: { nodes: [] } } } });
      const state = await readState(gh, REPOSITORY);
      const numbers = new Set(state.issues.map((one) => one.number));
      const kitchen = state.issues.find((one) => one.number === ticket)?.dependsOn.filter((n) => numbers.has(n) && n !== ticket);
      const board = boardOf({ issues: open, openPrs: [], closedPrs: [], now: NOW, blockedBy: new Map([[ticket, links]]) });
      assert.deepEqual(cardOf(board, ticket).waitsFor ?? [], kitchen, `body ${JSON.stringify(body)}, links ${links}`);
    }
  }
});

test("no read is added per card: a card without a `blocked by` link costs none, one with a link one read, kept until the issue changes", async () => {
  const kept = new Map();
  const read = async (summary: number, updated: string) => {
    const paths: string[] = [];
    const call: CallGitHub = async (path) => {
      paths.push(path);
      if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) {
        const many = Array.from({ length: 30 }, (_, i) => issue(100 + i, ["fire"]));
        return ok([issue(1, []), issue(2, ["fire"], "", { updated_at: updated, issue_dependencies_summary: { blocked_by: summary, total_blocked_by: summary } }), ...many]);
      }
      if (/\/dependencies\/blocked_by/.test(path)) return ok([{ number: 1, state: "open" }, { number: 7, state: "closed" }]);
      if (/\/pulls\?state=/.test(path)) return ok([]);
      if (/\/timeline/.test(path)) return ok([]);
      return { status: 404, data: {} };
    };
    const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW, kept });
    return { board, links: paths.filter((path) => path.includes("/dependencies/")).length, total: paths.filter((path) => !path.includes("/timeline")).length };
  };
  const none = await read(0, "a");
  assert.equal(none.links, 0);
  const one = await read(2, "a");
  assert.equal(one.links, 1);
  assert.equal(one.total, none.total + 1, "32 cards, one read more, whatever the timelines kept");
  assert.deepEqual(cardOf(one.board, 2).waitsFor, [1]);
  const again = await read(2, "a");
  assert.equal(again.links, 0, "kept while the issue is the same");
  assert.deepEqual(cardOf(again.board, 2).waitsFor, [1]);
});

test("the card draws `waits for` with a link to each ticket", () => {
  const doc = { createElement: (balise: string) => new Fake(balise) };
  const opened: number[] = [];
  const board: KitchenBoard = { columns: ["backlog", "ready", "cooking", "pass", "parked", "served"].map((key) => ({ key: key as never, title: key, cards: key === "ready" ? [{ ticket: 2, title: "T", url: "u", tries: 0, pr: null, waitsFor: [1, 3] }] : [] })) };
  const grid = kitchenBoardGrid(doc, board, { openIssue: (n: number) => void opened.push(n), openCard: () => undefined, showCard: () => undefined }) as unknown as Fake;
  const all = (node: Fake): Fake[] => [node, ...node.children.flatMap((c) => (typeof c === "string" ? [] : all(c)))];
  const waits = all(grid).find((one) => one.className === "board-card-tag") as Fake;
  assert.match(waits.textContent, /waits for/);
  const buttons = all(waits).filter((one) => one.balise === "button");
  assert.deepEqual(buttons.map((b) => b.textContent), ["#1", "#3"]);
  buttons[1]?.click();
  assert.deepEqual(opened, [3]);
});
