// The kanban of a project (app/src/board/kitchen-board.ts, #4482, #4507): read from the GitHub labels alone, through the
// rail reading itself (read.ts), against a fake GitHub that answers by path — nothing goes to the network.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CARD_READERS, boardOf, columnOf, boardOfFacts, readKitchenBoard, tokensOf, triesOf, type BoardCard, type KitchenBoard } from "../../src/board/kitchen-board.ts";
import { groupEpics } from "../../src/board/epic-groups.ts";
import type { CallGitHub, AnswerGitHub } from "../../src/account/board/client.ts";
import type { MemoryOfReads } from "../../src/board/rail-github.ts";
import { readTheBoardOfRepository, type BoardRead } from "../../src/board/read.ts";

const REPOSITORY = "chef/neuve";
const NOW = new Date("2026-11-26T12:00:00.000Z");
const HOUR = 3_600_000;
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
const issue = (number: number, labels: string[], extra: object = {}) => ({
  number,
  title: `Ticket ${number}`,
  html_url: `https://github.com/${REPOSITORY}/issues/${number}`,
  created_at: "2026-11-25T21:00:00Z",
  labels: labels.map((name) => ({ name })),
  ...extra,
});
const pr = (number: number, ticket: number, extra: object = {}) => ({ number, title: `#${ticket} — Ticket ${ticket}`, html_url: `https://github.com/${REPOSITORY}/pull/${number}`, head: { ref: `cook/${ticket}-github` }, body: `Closes #${ticket}`, updated_at: NOW.toISOString(), ...extra });
const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * HOUR).toISOString();

// One issue in each column, as the kitchen labels them (runtime/src/kitchen/kitchen.ts): #1 in the backlog, #2 ready, #3
// taken by a cook after one refusal, #4 delivered by PR #40 after two, #5 parked for the chef after the third, #6 served by
// PR #38 two hours ago. And what is none of them: a pull request the issues API lists, #7 served 30 hours ago, #9 whose PR
// was closed unmerged.
const OPEN = [
  issue(1, ["prio:2"]),
  issue(2, ["fire", "model:sonnet", "effort:medium"]),
  issue(3, ["fire", "taken", "try:1", "spent:340k"]),
  issue(4, ["fire", "in-pass", "try:1", "try:2"]),
  issue(5, ["fire", "parked:chef", "try:3"]),
  issue(40, [], { pull_request: {} }),
];
const OPEN_PRS = [pr(40, 4)];
const CLOSED_PRS = [pr(38, 6, { merged_at: at(2) }), pr(36, 7, { merged_at: at(30), updated_at: at(30) }), pr(35, 9, { merged_at: null, updated_at: at(1) })];

const labeled = (name: string, hoursAgo: number) => ({ event: "labeled", label: { name }, created_at: at(hoursAgo) });
const TIMELINES: Record<number, object[]> = {
  2: [labeled("fire", 5)],
  3: [labeled("fire", 9), labeled("taken", 4), { event: "commented", created_at: at(1) }],
  4: [labeled("taken", 8), labeled("in-pass", 2)],
  5: [labeled("parked:chef", 26)],
  6: [labeled("taken", 7), labeled("taken", 6)],
};

function github(): { appeler: CallGitHub; paths: string[] } {
  const paths: string[] = [];
  return {
    paths,
    appeler: async (path) => {
      paths.push(path);
      if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok(OPEN);
      if (path.startsWith(`/repos/${REPOSITORY}/pulls?state=open`)) return ok(OPEN_PRS);
      if (path.startsWith(`/repos/${REPOSITORY}/pulls?state=closed`)) return ok(CLOSED_PRS);
      if (path === `/repos/${REPOSITORY}`) return ok({ default_branch: "main", permissions: { push: true } });
      if (/\/pulls\/\d+$/.test(path)) return ok({ additions: 12, deletions: 3 });
      if (/\/issues\/\d+\/timeline/.test(path)) return ok(TIMELINES[Number(/issues\/(\d+)\//.exec(path)?.[1])] ?? []);
      return { status: 404, data: { message: "Not Found" } };
    },
  };
}

const ticketsByColumn = (board: KitchenBoard) => Object.fromEntries(board.columns.map(({ key, cards }) => [key, cards.map(({ ticket }) => ticket)]));
const cardOf = (board: KitchenBoard, ticket: number) => board.columns.flatMap(({ cards }) => cards).find((card) => card.ticket === ticket) ?? assert.fail(`no card #${ticket}`);

test("a project: one issue in each of the six columns, from its labels alone", async () => {
  const { appeler: call } = github();
  const readOne = (await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => NOW })) as BoardRead;
  assert.equal(readOne.lu, true);
  const board = readOne.faits.kitchenBoard as KitchenBoard;
  assert.deepEqual(board.columns.map(({ title }) => title), ["Backlog", "Ready", "Cooking", "Pass", "Parked", "Served"]);
  assert.deepEqual(ticketsByColumn(board), { backlog: [1], ready: [2], cooking: [3], pass: [4], parked: [5], served: [6] });
  // Its try count and its links: the issue, and the pull request that delivers or served it.
  assert.deepEqual(cardOf(board, 3), { ticket: 3, title: "Ticket 3", url: `https://github.com/${REPOSITORY}/issues/3`, tries: 1, tokens: 340_000, pr: null, durationMs: 4 * HOUR, size: "medium", fact: { text: "Try 2 of 3" }, facts: [{ text: "4h in column" }, { text: "try 2 of 3" }, { text: "340k tokens" }] });
  assert.deepEqual(cardOf(board, 4), { ticket: 4, title: "Ticket 4", url: `https://github.com/${REPOSITORY}/issues/4`, tries: 2, pr: { number: 40, url: `https://github.com/${REPOSITORY}/pull/40` }, durationMs: 2 * HOUR, lines: { added: 12, removed: 3 }, size: "medium", fact: { text: "Last try, 3 of 3", yellow: true }, facts: [{ text: "2h in column" }, { text: "PR #40" }, { text: "+12 −3" }, { text: "last try · 3 of 3", yellow: true }] });
  assert.deepEqual(cardOf(board, 5), { ticket: 5, title: "Ticket 5", url: `https://github.com/${REPOSITORY}/issues/5`, tries: 3, pr: null, forTheChef: true, durationMs: 26 * HOUR, size: "large", action: "Answer", fact: { text: "Waits for you" }, facts: [{ text: "26h in column" }, { text: "last try · 3 of 3", yellow: true }] });
  assert.deepEqual(cardOf(board, 6), { ticket: 6, title: "Ticket 6", url: `https://github.com/${REPOSITORY}/issues/6`, tries: 0, pr: { number: 38, url: `https://github.com/${REPOSITORY}/pull/38` }, mergedAt: Date.parse(at(2)), durationMs: 4 * HOUR, lines: { added: 12, removed: 3 }, size: "small", summary: "Merged 2 h ago.", fact: { text: "PR #38, +12 −3" }, facts: [{ text: "PR #38" }, { text: "+12 −3" }] });
  // The old rail stays empty, and its line says the board.
  assert.deepEqual(readOne.faits.rail, []);
  assert.deepEqual(readOne.faits.compteurs, { rail: 1, auTravail: 1, aLaPass: 1, attend: 0, livres24h: 1 });
  assert.deepEqual(readOne.cuisine.rubriques.find(({ titre: title }) => title === "rail")?.lignes, ["1 ready · 1 cooking · 1 in pass · 1 parked"]);
  // The chef's TODO reads its `parked:chef` issues from the same list (#4474); there is no "before the rail".
  assert.deepEqual(readOne.parqueesPourLeChef?.map(({ ticket }) => ticket), [5]);
  assert.equal("avantLeRail" in readOne, false);
});

// Every project is on the new kitchen (#4507): none is asked for `.brigade/kitchen.json` first, and none is read as the old
// rail — no `fire` list, no claim, no event, no check run, no station.
test("nothing of the old runtime is read: no claim, no event, no check run, no station", async () => {
  const { appeler: call, paths } = github();
  await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => NOW });
  const read = paths.map((path) => path.replace(/[?&](per_page|page)=\d+/g, ""));
  assert.deepEqual([...new Set(read)].sort(), [
    `/repos/${REPOSITORY}`,
    // The Cooking card's comments since its take: its cook's plan (#4052).
    `/repos/${REPOSITORY}/issues/2/timeline`,
    `/repos/${REPOSITORY}/issues/3/comments?since=2026-11-26T08:00:00.000Z`,
    `/repos/${REPOSITORY}/issues/3/timeline`,
    `/repos/${REPOSITORY}/issues/4/timeline`,
    `/repos/${REPOSITORY}/issues/5/timeline`,
    `/repos/${REPOSITORY}/issues/6/timeline`,
    `/repos/${REPOSITORY}/issues?state=open&sort=created&direction=asc`,
    `/repos/${REPOSITORY}/pulls/38`,
    `/repos/${REPOSITORY}/pulls/40`,
    `/repos/${REPOSITORY}/pulls?state=closed&sort=updated&direction=desc`,
    `/repos/${REPOSITORY}/pulls?state=open`,
  ]);
});

test("the column of an issue: parked first, whatever else it carries, then the furthest step", () => {
  assert.equal(columnOf([]), "backlog");
  assert.equal(columnOf(["idea"]), "backlog");
  assert.equal(columnOf(["fire"]), "ready");
  assert.equal(columnOf(["fire", "taken"]), "cooking");
  assert.equal(columnOf(["fire", "in-pass"]), "pass");
  assert.equal(columnOf(["fire", "taken", "parked:chef"]), "parked");
  assert.equal(columnOf(["parked"]), "parked");
  assert.equal(columnOf(["fire", "parked:until-friday"]), "parked");
  // The old process's waiting labels, which the kitchen still reads as parked (runtime/src/kitchen/decide.ts).
  assert.equal(columnOf(["fire", "waiting"]), "parked");
  assert.equal(triesOf(["try:1", "try:2"]), 2);
  assert.equal(triesOf(["fire"]), 0);
});

test("each column in the kitchen's order: priority, then age; Served, the latest merged first", () => {
  const now = NOW.getTime();
  const board = boardOf({
    issues: [issue(12, ["fire", "prio:3"]), issue(10, ["fire"]), issue(11, ["fire", "prio:1"]), issue(13, ["parked"])],
    openPrs: [],
    closedPrs: [pr(51, 20, { merged_at: at(5) }), pr(52, 21, { merged_at: at(1) }), pr(53, 20, { merged_at: at(3) })],
    now,
  });
  assert.deepEqual(ticketsByColumn(board), { backlog: [], ready: [11, 12, 10], cooking: [], pass: [], parked: [13], served: [21, 20] });
  assert.equal(cardOf(board, 20).pr?.number, 53, "the latest merge of a ticket served twice");
  assert.equal(cardOf(board, 13).forTheChef, undefined);
});

test("`kitchenBoard` read back from `facts`: the board as written, and nothing from a malformed one", () => {
  const board = boardOf({ issues: OPEN, openPrs: OPEN_PRS, closedPrs: CLOSED_PRS, now: NOW.getTime() });
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify(board))), { kitchenBoard: board });
  assert.deepEqual(boardOfFacts(undefined), {});
  assert.deepEqual(boardOfFacts({ columns: board.columns.slice(1) }), {});
  assert.deepEqual(boardOfFacts({ columns: board.columns.map((column) => ({ ...column, cards: [{ ticket: "1" }] })) }), {});
});

test("a card shows how long it has been in its column, and a served one how long it took; a card with a PR shows its lines", async () => {
  const { appeler: call } = github();
  const readOne = (await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => NOW })) as BoardRead;
  const board = readOne.faits.kitchenBoard as KitchenBoard;
  assert.equal(cardOf(board, 1).durationMs, undefined, "the backlog has no column label");
  assert.equal(cardOf(board, 2).durationMs, 5 * HOUR, "Ready: since `fire`");
  assert.equal(cardOf(board, 3).durationMs, 4 * HOUR, "Cooking: since `taken`, not since `fire`");
  assert.equal(cardOf(board, 4).durationMs, 2 * HOUR, "Pass: since `in-pass`");
  assert.equal(cardOf(board, 5).durationMs, 26 * HOUR, "Parked: since `parked:chef`");
  assert.equal(cardOf(board, 6).durationMs, 4 * HOUR, "Served: from the latest `taken` to the merge (2 h ago, taken 6 h ago)");
  assert.deepEqual(cardOf(board, 4).lines, { added: 12, removed: 3 });
  assert.deepEqual(cardOf(board, 6).lines, { added: 12, removed: 3 });
  assert.equal(cardOf(board, 3).lines, undefined, "no PR, no lines");
  assert.ok(!JSON.stringify(board).includes("station"), "no station: GitHub holds none");
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify(board))), { kitchenBoard: board });
});

test("a reading of the timeline or the PR GitHub refuses leaves the card without it, and the board is still read", async () => {
  const { appeler: call } = github();
  const refusing: CallGitHub = async (path) => (/\/timeline|\/pulls\/\d+$/.test(path) ? { status: 500, data: {} } : call(path));
  const readOne = (await readTheBoardOfRepository({ depot: REPOSITORY, appeler: refusing, maintenant: () => NOW })) as BoardRead;
  assert.equal(readOne.lu, true);
  assert.deepEqual(cardOf(readOne.faits.kitchenBoard as KitchenBoard, 4), { ticket: 4, title: "Ticket 4", url: `https://github.com/${REPOSITORY}/issues/4`, tries: 2, pr: { number: 40, url: `https://github.com/${REPOSITORY}/pull/40` }, size: "medium", fact: { text: "Last try, 3 of 3", yellow: true }, facts: [{ text: "PR #40" }, { text: "last try · 3 of 3", yellow: true }] });
});

test("an unchanged card is read again for free: the second reading answers 304 to every card's reads", async () => {
  const memory: MemoryOfReads = new Map();
  const { appeler: inner } = github();
  let full = 0;
  const call: CallGitHub = async (path, headers) => {
    if (/\/timeline|\/pulls\/\d+$/.test(path)) {
      if (headers?.["If-None-Match"] === "v1") return { status: 304, data: null };
      full++;
      return { ...(await inner(path)), etag: "v1" };
    }
    return inner(path);
  };
  await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => NOW, memoire: memory });
  const first = full;
  const again = (await readTheBoardOfRepository({ depot: REPOSITORY, appeler: call, maintenant: () => NOW, memoire: memory })) as BoardRead;
  assert.equal(full, first, "no counted read the second time");
  assert.equal(cardOf(again.faits.kitchenBoard as KitchenBoard, 4).lines?.added, 12);
});

// #4627 : what a card's timeline gave is kept under its labels, one entry per ticket and column — a card that goes taken →
// in-pass → taken with the same labels (sent back for a conflict, no new `try:N`) reads its timeline again.
test("a card back in a column with the same labels reads its timeline again, and shows its new time", async () => {
  const kept = new Map();
  const state = { labels: ["fire", "taken", "try:1"], taken: [labeled("taken", 9)] };
  const read = async (labels: string[], taken: object[]) => {
    const paths: string[] = [];
    const call: CallGitHub = async (path) => {
      paths.push(path);
      if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok([issue(3, labels)]);
      if (/\/pulls\?state=/.test(path)) return ok([]);
      if (/\/issues\/3\/timeline/.test(path)) return ok(taken);
      return { status: 404, data: { message: "Not Found" } };
    };
    const { readKitchenBoard } = await import("../../src/board/kitchen-board.ts");
    const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW.getTime(), kept });
    return { card: cardOf(board, 3), timelines: paths.filter((path) => path.includes("/timeline")).length };
  };
  const first = await read(state.labels, state.taken);
  assert.equal(first.card.durationMs, 9 * HOUR);
  assert.equal((await read(state.labels, state.taken)).timelines, 0, "same labels: kept");
  const inPass = await read(["fire", "in-pass", "try:1"], [...state.taken, labeled("in-pass", 5)]);
  assert.equal(inPass.card.durationMs, 5 * HOUR);
  const back = await read(state.labels, [...state.taken, labeled("in-pass", 5), labeled("taken", 1)]);
  assert.equal(back.timelines, 1, "back to the first labels: read again");
  assert.equal(back.card.durationMs, 1 * HOUR);
});

// #4826 : the epics. A child says `Epic: #N` in its body; the epic is no card, but an entry of `epics`.
const child = (number: number, epic: number, labels: string[] = ["fire"]) => issue(number, labels, { body: `Do it.\n\nEpic: #${epic}` });
const epicIssue = (number: number, labels: string[] = []) => issue(number, ["epic", ...labels]);
const cardsCount = (board: KitchenBoard) => board.columns.reduce((sum, { cards }) => sum + cards.length, 0);

test("two epics of 3 and 2 children and 2 lone tickets: 7 cards, no epic among them", () => {
  const issues = [epicIssue(10), epicIssue(20), child(11, 10), child(12, 10, ["fire", "taken"]), child(13, 10, []), child(21, 20, ["fire", "in-pass"]), child(22, 20, ["parked:x"]), issue(30, ["fire"]), issue(31, [])];
  const board = boardOf({ issues, openPrs: [], closedPrs: [], now: NOW.getTime() });
  const all = board.columns.flatMap(({ cards }) => cards.map(({ ticket }) => ticket));
  assert.equal(cardsCount(board), 7);
  assert.deepEqual([...all].sort((a, b) => a - b), [11, 12, 13, 21, 22, 30, 31]);
  assert.equal(board.columns.map(({ cards }) => cards.length).reduce((a, b) => a + b, 0), 7);
  assert.equal(cardOf(board, 11).epic, 10);
  assert.equal(cardOf(board, 30).epic, undefined);
  assert.deepEqual(board.epics?.map(({ number, children, ready, cooking, pass, parked }) => [number, children, ready, cooking, pass, parked]), [[10, 3, 1, 1, 0, 0], [20, 2, 0, 0, 1, 1]]);
});

test("an epic is on the rail when it carries `fire` (#5634)", () => {
  const board = boardOf({ issues: [epicIssue(10, ["fire"]), epicIssue(11, ["product", "triage", "prio:2"])], openPrs: [], closedPrs: [], now: NOW.getTime() });
  assert.deepEqual(board.epics?.map((one) => one.onTheRail), [true, undefined]);
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify(board))).kitchenBoard?.epics?.map((one) => one.onTheRail), [true, undefined], "the board handed over in the facts keeps `onTheRail`");
});

test("an epic not split yet says which split epic of its group it waits on; none while that one has only its final PR left (#6327)", () => {
  // lectore, 24 December 2026: #57's final PR is open, its two children closed; #133, #135, #136 wait unsplit, without `fire`.
  const finalPr = { number: 90, html_url: `https://github.com/${REPOSITORY}/pull/90`, head: { ref: "epic/57" }, base: { ref: "main" }, body: "" };
  const waits = (issues: ReturnType<typeof issue>[]) => boardOf({ issues, openPrs: [finalPr], closedPrs: [], now: NOW.getTime(), closedChildren: new Map([[57, 2]]) }).epics?.map((one) => [one.number, one.waitsOn]);
  const unsplit = [epicIssue(133, ["prio:1"]), epicIssue(135, ["prio:1"]), epicIssue(136, ["prio:2"]), epicIssue(140, ["prio:0"]), epicIssue(141, ["prio:1", "parked"])];
  assert.deepEqual(waits([epicIssue(57, ["prio:1", "in-pass"]), ...unsplit]), [[57, undefined], [133, undefined], [135, undefined], [136, undefined], [140, undefined], [141, undefined]]);
  // #133 split and cooked: the others of its group wait on it; the prio:0 one and the parked one do not.
  assert.deepEqual(waits([epicIssue(57, ["prio:1", "in-pass"]), ...unsplit, child(150, 133)]), [[57, undefined], [133, undefined], [135, 133], [136, 133], [140, undefined], [141, undefined]]);
  // #57 sent back with a child: it is cooked again, and they wait on it.
  const board = boardOf({ issues: [epicIssue(57, ["prio:1"]), child(58, 57), ...unsplit], openPrs: [finalPr], closedPrs: [], now: NOW.getTime(), closedChildren: new Map([[57, 2]]) });
  assert.deepEqual(board.epics?.map((one) => one.waitsOn), [undefined, 57, 57, 57, undefined, undefined]);
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify(board))).kitchenBoard?.epics?.map((one) => one.waitsOn), [undefined, 57, 57, 57, undefined, undefined], "the board handed over in the facts keeps `waitsOn`");
});

test("an epic whose every ticket left waits for a human says so, and holds back no epic of its group (#6497)", () => {
  for (const labels of [["fire", "parked:chef"], ["human"]]) {
    const board = boardOf({ issues: [epicIssue(6394, ["prio:1"]), child(6409, 6394, labels), epicIssue(6395, ["prio:1"])], openPrs: [], closedPrs: [], now: NOW.getTime(), closedChildren: new Map([[6394, 3]]) });
    assert.deepEqual(board.epics?.map((one) => [one.number, one.left, one.waitsOn]), [[6394, [{ ticket: 6409, why: "human" }], undefined], [6395, [], undefined]], labels.join(" "));
    assert.deepEqual(groupEpics(board).waiting.map((one) => [one.epic.number, one.todo]), [[6394, "Ticket 6409 · #6409"]], labels.join(" "));
  }
});

test("an epic parked for the chef stays a card, and is an entry too", () => {
  const board = boardOf({ issues: [epicIssue(10, ["parked:chef"])], openPrs: [], closedPrs: [], now: NOW.getTime() });
  assert.deepEqual(ticketsByColumn(board).parked, [10]);
  assert.equal(board.epics?.[0]?.forTheChef, true);
});

test("an epic without child parked by the `parked` label alone is parked, not chef's", () => {
  const board = boardOf({ issues: [epicIssue(10, ["parked"]), epicIssue(11, [])], openPrs: [], closedPrs: [], now: NOW.getTime() });
  assert.equal(board.epics?.[0]?.isParked, true);
  assert.equal(board.epics?.[0]?.forTheChef, false);
  assert.equal(board.epics?.[1]?.isParked, false);
});

test("an epic with 6 children, 4 of them closed, says 4 done out of 6; its open PR is on it", () => {
  const epicPr = { number: 90, html_url: `https://github.com/${REPOSITORY}/pull/90`, head: { ref: "epic/10" }, base: { ref: "main" }, body: "" };
  const board = boardOf({ issues: [epicIssue(10), child(11, 10), child(12, 10)], openPrs: [epicPr], closedPrs: [], now: NOW.getTime(), closedChildren: new Map([[10, 4]]) });
  const epic = board.epics?.[0];
  assert.equal(epic?.children, 6);
  assert.equal(epic?.done, 4);
  assert.deepEqual(epic?.pr, { number: 90, url: epicPr.html_url });
});

test("a child merged on its epic's branch is in Served, marked not released, even past the day", () => {
  const merged = { number: 50, title: "#11 — Ticket 11", html_url: `https://github.com/${REPOSITORY}/pull/50`, head: { ref: "cook/11-github" }, base: { ref: "epic/10" }, body: "", merged_at: at(40) };
  const board = boardOf({ issues: [epicIssue(10), child(11, 10), child(12, 10)], openPrs: [], closedPrs: [merged], now: NOW.getTime() });
  assert.deepEqual(ticketsByColumn(board).served, [11]);
  assert.ok(!ticketsByColumn(board).ready?.includes(11));
  assert.equal(cardOf(board, 11).notReleased, true);
  assert.equal(cardOf(board, 11).epic, 10);
  assert.equal(board.epics?.[0]?.done, 1);
  assert.equal(board.epics?.[0]?.children, 2);
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify(board))), { kitchenBoard: board });
});

test("with no open epic, the board is what it was: no `epics`, no `epic` on a card", () => {
  const board = boardOf({ issues: OPEN, openPrs: OPEN_PRS, closedPrs: CLOSED_PRS, now: NOW.getTime() });
  assert.deepEqual(Object.keys(board), ["columns"]);
  assert.ok(!JSON.stringify(board).includes("epic"));
  assert.deepEqual(ticketsByColumn(board), { backlog: [1], ready: [2], cooking: [3], pass: [4], parked: [5], served: [6] });
});

test("the GitHub requests of the epics do not grow with the number of cards", async () => {
  const counted = async (cards: number) => {
    const issues = [epicIssue(10), ...Array.from({ length: cards }, (_, i) => child(100 + i, 10))];
    const paths: string[] = [];
    const call: CallGitHub = async (path) => {
      paths.push(path);
      if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok(issues);
      if (path.startsWith("/search/issues")) return ok({ items: [{ number: 1, state: "closed", body: "Epic: #10" }] });
      if (path.startsWith(`/repos/${REPOSITORY}/pulls?`)) return ok([]);
      return ok([]);
    };
    const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW.getTime() });
    assert.equal(board.epics?.[0]?.done, 1);
    return paths.filter((path) => !/\/timeline/.test(path)).length;
  };
  assert.equal(await counted(3), await counted(40));
});

test("a child the kitchen split counts for nothing, closed as not planned; each of its replacements counts once (#4967, 3)", async () => {
  // #11 was split into #12 (merged and closed) and #13 (open): the epic has two children, one done.
  const call: CallGitHub = async (path) => {
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok([epicIssue(10), issue(13, ["fire"], { body: "Second half.\n\nEpic: #10\nSplit from #11." })]);
    if (path.startsWith("/search/issues")) return ok({ items: [{ number: 11, state: "closed", state_reason: "not_planned", body: "All of it.\n\nEpic: #10" }, { number: 12, state: "closed", state_reason: "completed", body: "First half.\n\nEpic: #10\nSplit from #11." }] });
    return ok([]);
  };
  const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW.getTime() });
  assert.deepEqual([board.epics?.[0]?.children, board.epics?.[0]?.done, board.epics?.[0]?.ready], [2, 1, 1]);
});

test("boardOfFacts keeps rejecting a malformed epic", () => {
  const good = boardOf({ issues: [epicIssue(10), child(11, 10)], openPrs: [], closedPrs: [], now: NOW.getTime() });
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify(good))), { kitchenBoard: good });
  assert.deepEqual(boardOfFacts({ ...good, epics: [{ ...good.epics![0], done: "4" }] }), {});
  assert.deepEqual(boardOfFacts({ ...good, epics: "x" }), {});
});

// #4835: the line adds up, and says what the epic waits for.
test("an epic with children in every state: backlog + ready + cooking + pass + parked + done is the total", () => {
  const issues = [epicIssue(10), child(11, 10, []), child(12, 10), child(13, 10, ["fire", "taken"]), child(14, 10, ["fire", "in-pass"]), child(15, 10, ["parked:x"])];
  const epic = boardOf({ issues, openPrs: [], closedPrs: [], now: NOW.getTime(), closedChildren: new Map([[10, 3]]) }).epics?.[0];
  assert.deepEqual([epic?.done, epic?.backlog, epic?.ready, epic?.cooking, epic?.pass, epic?.parked, epic?.children], [3, 1, 1, 1, 1, 1, 8]);
  assert.equal((epic?.done ?? 0) + (epic?.backlog ?? 0) + (epic?.ready ?? 0) + (epic?.cooking ?? 0) + (epic?.pass ?? 0) + (epic?.parked ?? 0), epic?.children);
});

test("a child left in Backlog says why: `human`, an open `Depends on`, or nothing but the kitchen's turn", () => {
  const issues = [
    epicIssue(10),
    issue(11, ["human"], { body: "Ask.\n\nEpic: #10" }),
    issue(12, [], { body: "Then.\n\nDepends on #11\n\nEpic: #10" }),
    issue(13, [], { body: "Free.\n\nDepends on #99\n\nEpic: #10" }),
    issue(14, ["parked:x"], { body: "Epic: #10" }),
  ];
  const left = boardOf({ issues, openPrs: [], closedPrs: [], now: NOW.getTime() }).epics?.[0]?.left;
  assert.deepEqual(left, [{ ticket: 11, why: "human" }, { ticket: 12, why: "depends", on: 11 }, { ticket: 13, why: "idle" }, { ticket: 14, why: "parked" }]);
});

test("a Backlog card carries its kind from its labels: idea, bug, product need, information; other work has none (#5321)", () => {
  const board = boardOf({
    issues: [issue(30, ["idea"]), issue(31, ["fix"]), issue(32, ["bug"]), issue(33, ["product", "triage"]), issue(34, ["info"]), issue(35, ["prio:2"]), issue(36, ["idea", "fix"]), issue(37, ["fire", "fix"])],
    openPrs: [],
    closedPrs: [],
    now: NOW.getTime(),
  });
  const kinds = Object.fromEntries([30, 31, 32, 33, 34, 35, 36, 37].map((n) => [n, cardOf(board, n).kind]));
  assert.deepEqual(kinds, { 30: "idea", 31: "bug", 32: "bug", 33: "need", 34: "information", 35: undefined, 36: "idea", 37: undefined });
  // Ideas stay in the Backlog and stay counted.
  assert.deepEqual(board.columns.find(({ key }) => key === "backlog")?.cards.map(({ ticket }) => ticket).sort(), [30, 31, 32, 33, 34, 35, 36]);
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify(board))), { kitchenBoard: board });
});

test("a card's tokens come from its `spent:` label, the highest if it carries two, and from nothing else (#4046)", () => {
  assert.equal(tokensOf(["fire", "spent:1.2m"]), 1_200_000);
  assert.equal(tokensOf(["spent:43k", "spent:340k", "try:2"]), 340_000);
  assert.equal(tokensOf(["fire", "spent:lots", "spent:"]), undefined);
});

test("a card field with no reader in boardOfFacts does not compile, and every field of a card survives the main process", () => {
  // @ts-expect-error — a field added to BoardCard needs its reader in CARD_READERS (kitchen-board.ts) or it never reaches the view.
  const forgotten: { [K in keyof Required<BoardCard & { newField: number }>]: unknown } = CARD_READERS;
  void forgotten;
  const full: Required<BoardCard> = {
    ticket: 7, title: "t", url: "u", tries: 2, tokens: 340_000, byRole: { cook: 200_000, pass: 100_000, manager: 20_000, supervisor: 10_000, closer: 10_000 }, pr: { number: 8, url: "p" }, forTheChef: true, waitsFor: [3], durationMs: 5, lines: { added: 4, removed: 1 },
    epic: 9, notReleased: true, mergedAt: 11, size: "small", action: "Answer", urgent: true, fact: { text: "f", yellow: true }, facts: [{ text: "a" }, { text: "b", yellow: true }], summary: "s", kind: "need", plan: [{ text: "p", state: "doing" }], untrusted: true,
    priority: 0, waiting: { who: "w", what: "x", followUp: "2026-12-12" }, takeFailed: "why", cookedOn: "open-model",
  };
  const columns = ["backlog", "ready", "cooking", "pass", "parked", "served"].map((key) => ({ key, title: key, cards: key === "pass" ? [full] : [] }));
  assert.deepEqual(boardOfFacts(JSON.parse(JSON.stringify({ columns }))), { kitchenBoard: { columns } });
});
