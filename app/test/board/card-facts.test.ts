// A card's size, its action, its one key fact and its place in the column (docs/app.md, #5277), from labels and durations alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withDesigns, withFacts } from "../../src/board/card-facts.ts";
import { readKitchenBoard, boardOf, type BoardCard, type BoardColumn } from "../../src/board/kitchen-board.ts";

const NOW = Date.parse("2026-11-26T12:00:00Z");
const MIN = 60_000;
const issue = (number: number, labels: string[], extra: object = {}) => ({ number, title: `T${number}`, html_url: `https://github.com/o/r/issues/${number}`, labels: labels.map((name) => ({ name })), ...extra });
const cards = (...issues: ReturnType<typeof issue>[]) => Object.fromEntries(boardOf({ issues: issues, openPrs: [], closedPrs: [], now: NOW }).columns.flatMap((c) => c.cards.map((card) => [card.ticket, card])));
const card = (extra: Partial<BoardCard> = {}): BoardCard => ({ ticket: 1, title: "t", url: "", tries: 0, pr: null, size: "medium", ...extra });
const column = (key: BoardColumn["key"], ...list: BoardCard[]): BoardColumn => ({ key, title: key, cards: list });
const served = (...ms: number[]) => column("served", ...ms.map((durationMs, i) => card({ ticket: 100 + i, size: "small", durationMs })));
const factOf = (key: BoardColumn["key"], one: BoardCard, ...others: BoardColumn[]) => withFacts([column(key, one), ...others], new Set([100, 101, 102, 103, 104]))[0]?.cards[0]?.fact;

test("each size: large when a human must act, medium when moving or takable, small for a record", () => {
  const by = cards(issue(1, ["parked:chef"]), issue(2, ["parked:chef", "approved"]), issue(3, ["human"]), issue(4, ["fire"]), issue(5, ["fire", "taken"]), issue(6, ["fire", "taken", "in-pass"]), issue(7, []), issue(8, ["parked"]), issue(9, ["fire"], { body: "Depends on #7" }));
  assert.deepEqual(Object.values(by).map((one) => one.size), ["large", "large", "large", "medium", "medium", "medium", "small", "small", "small"]);
  const done = boardOf({ issues: [], openPrs: [], closedPrs: [{ number: 5, title: "#5 — x", html_url: "https://github.com/o/r/pull/5", head: { ref: "cook/5-a" }, merged_at: "2026-11-26T11:00:00Z" }], now: NOW }).columns.find((c) => c.key === "served");
  assert.equal(done?.cards[0]?.size, "small");
});

test("each action of a large card", () => {
  const by = cards(issue(1, ["parked:chef"]), issue(2, ["parked:chef", "approved"]), issue(3, ["human"]), issue(4, ["fire"]));
  assert.deepEqual([1, 2, 3, 4].map((n) => by[n]?.action), ["Answer", "Review and merge", "See what to do", undefined]);
  const [design] = withDesigns([column("parked", card({ ticket: 1, size: "large", action: "Answer" }), card({ ticket: 2, size: "large", action: "Answer" }), card({ ticket: 3, size: "large", action: "Answer" }))], new Map([[1, "review"], [2, "sketches"]]), new Set([3]));
  assert.deepEqual(design?.cards.map((one) => [one.size, one.action]), [["large", "Review"], ["large", "Choose a direction"], ["small", undefined]]);
});

test("only the first key fact shows, in the order: human action, last try, longer than usual, urgent, second try, PR, time", () => {
  const slow = served(10 * MIN, 10 * MIN, 10 * MIN, 10 * MIN, 10 * MIN);
  const all = card({ action: "Answer", tries: 2, urgent: true, pr: { number: 7, url: "" }, lines: { added: 4, removed: 1 }, durationMs: 90 * MIN });
  assert.deepEqual(factOf("cooking", all, slow), { text: "Waits for you" });
  const { action: _a, ...noAction } = all;
  assert.deepEqual(factOf("cooking", noAction, slow), { text: "Last try, 3 of 3", yellow: true });
  assert.deepEqual(factOf("cooking", { ...noAction, tries: 1 }, slow), { text: "1h 30m, longer than usual", yellow: true });
  assert.deepEqual(factOf("cooking", { ...noAction, tries: 1, durationMs: 22 * MIN }, slow), { text: "Urgent" });
  assert.deepEqual(factOf("cooking", { ...noAction, tries: 1, durationMs: 22 * MIN, urgent: undefined }, slow), { text: "Try 2 of 3" });
  assert.deepEqual(factOf("cooking", { ...noAction, tries: 0, durationMs: 22 * MIN, urgent: undefined }, slow), { text: "PR #7, +4 −1" });
  assert.deepEqual(factOf("ready", card({ durationMs: 30 * MIN }), slow), { text: "30m" });
  assert.equal(factOf("ready", card(), slow), undefined);
  assert.deepEqual(factOf("parked", card({ action: "Review and merge", size: "large", pr: { number: 7, url: "" }, lines: { added: 4, removed: 1 } })), { text: "PR #7, +4 −1" });
});

test("longer than usual: none under 5 durations, only above both thresholds, only on Cooking and Pass", () => {
  const long = (ms: number) => card({ durationMs: ms });
  assert.equal(factOf("cooking", long(600 * MIN), served(10 * MIN, 10 * MIN, 10 * MIN, 10 * MIN))?.yellow, undefined, "4 durations: no alert");
  const five = served(10 * MIN, 10 * MIN, 10 * MIN, 10 * MIN, 10 * MIN);
  assert.equal(factOf("cooking", long(25 * MIN), five)?.yellow, undefined, "twice the median (20) passed, the median plus 15 (25) not");
  assert.equal(factOf("cooking", long(26 * MIN), five)?.yellow, true);
  const big = served(60 * MIN, 60 * MIN, 60 * MIN, 60 * MIN, 60 * MIN);
  assert.equal(factOf("pass", long(119 * MIN), big)?.yellow, undefined, "the median plus 15 passed, twice the median (120) not");
  assert.equal(factOf("pass", long(121 * MIN), big)?.text, "2h 1m, longer than usual");
  for (const key of ["ready", "backlog", "parked", "served"] as const) assert.equal(factOf(key, long(500 * MIN), five)?.yellow, undefined, key);
});

test("inside a column: large, then medium, then small; within a size, the order stays; no card is lost", () => {
  const by = boardOf({ issues: [issue(1, ["prio:1"]), issue(2, ["prio:2", "human"]), issue(3, ["prio:3", "human"]), issue(4, ["prio:0"])], openPrs: [], closedPrs: [], now: NOW });
  assert.deepEqual(by.columns.find((c) => c.key === "backlog")?.cards.map((one) => one.ticket), [2, 3, 4, 1]);
  assert.equal(by.columns.flatMap((c) => c.cards).length, 4);
  assert.equal(cards(issue(4, ["prio:0", "fire"]))[4]?.urgent, true);
});

test("longer than usual: a child merged on its epic more than a day ago is not in the median", async () => {
  const REPO = "o/r";
  const iso = (minutesAgo: number) => new Date(NOW - minutesAgo * MIN).toISOString();
  const merged = (n: number, ticket: number, minutesAgo: number, base: string) => ({ number: n, title: `#${ticket} — T${ticket}`, html_url: `https://github.com/${REPO}/pull/${n}`, head: { ref: `cook/${ticket}-github` }, base: { ref: base }, body: "", merged_at: iso(minutesAgo), updated_at: iso(minutesAgo) });
  const run = async (recent: number) => {
    const call = async (path: string) => {
      const data = path.startsWith(`/repos/${REPO}/issues?state=open`) ? [issue(1, ["fire", "taken"]), issue(10, ["epic"])]
        : path.includes("/timeline") ? [{ event: "labeled", label: { name: path.includes("/issues/1/") ? "taken" : "taken" }, created_at: iso(path.includes("/issues/1/") ? 60 : 60 + 10) }]
        : path.startsWith(`/repos/${REPO}/pulls?state=closed&sort`) ? Array.from({ length: recent }, (_, i) => merged(50 + i, 21 + i, 60, "main"))
        : path.startsWith(`/repos/${REPO}/pulls?state=closed&base`) ? [merged(70, 30, 40 * 60, "epic/10")]
        : path.startsWith("/search/issues") ? { items: [] }
        : [];
      return { status: 200, data } as never;
    };
    return (await readKitchenBoard({ depot: REPO, appeler: call, now: NOW })).board.columns.find((c) => c.key === "cooking")?.cards[0]?.fact;
  };
  assert.equal((await run(4))?.yellow, undefined, "4 recent durations and 1 old one: 4 in the day, no alert");
  assert.equal((await run(5))?.text, "1h 0m, longer than usual", "5 recent durations: the alert");
});

test("a card assigned to someone else loses \"Waits for you\" with its action and shows the next fact", () => {
  const [parked] = withDesigns([column("parked", card({ ticket: 3, size: "large", action: "Answer", tries: 1, fact: { text: "Waits for you" } }), card({ ticket: 4, size: "large", action: "Answer", fact: { text: "Waits for you" } }))], new Map(), new Set([3, 4]));
  assert.deepEqual(parked?.cards.map(({ size, action, fact }) => [size, action, fact]), [["small", undefined, { text: "Try 2 of 3" }], ["small", undefined, undefined]]);
});

test("a card's tags (#5319): every fact it has, in one row — time in column, PR, lines, try, urgent, longer than usual; none for a record's time", () => {
  const five = served(10 * MIN, 10 * MIN, 10 * MIN, 10 * MIN, 10 * MIN);
  const tagsOf = (key: BoardColumn["key"], one: BoardCard) => withFacts([column(key, one), five], new Set([100, 101, 102, 103, 104]))[0]?.cards[0]?.facts;
  assert.deepEqual(tagsOf("cooking", card({ tries: 2, urgent: true, pr: { number: 7, url: "" }, lines: { added: 4, removed: 1 }, durationMs: 90 * MIN })), [
    { text: "1h 30m in column" }, { text: "PR #7" }, { text: "+4 −1" }, { text: "last try · 3 of 3", yellow: true }, { text: "urgent" }, { text: "longer than usual", yellow: true },
  ]);
  assert.deepEqual(tagsOf("ready", card({ tries: 1, durationMs: 2 * 60 * MIN })), [{ text: "2h in column" }, { text: "try 2 of 3" }]);
  assert.deepEqual(tagsOf("parked", card({ size: "large", action: "Answer", durationMs: 72 * 60 * MIN })), [{ text: "3d in column" }]);
  assert.deepEqual(tagsOf("served", card({ size: "small", durationMs: 40 * MIN, pr: { number: 9, url: "" } })), [{ text: "PR #9" }]);
  assert.deepEqual(tagsOf("backlog", card()), []);
});

test("a card's summary (#5319): the first line of prose of the ticket, without markdown, headings or metadata", () => {
  const by = cards(
    issue(1, [], { body: "## Context\n\nEpic: #5\n\nThe **chef** asks for a [readable](http://x) card.\nSecond line." }),
    issue(2, [], { body: "```\ncode\n```\n- [ ] Show `every` step" }),
    issue(3, [], { body: "## Only a heading\nDepends on #1" }),
    issue(4, [], { body: `${"word ".repeat(60)}` }),
    issue(5, []),
  );
  assert.equal(by[1]?.summary, "The chef asks for a readable card.");
  assert.equal(by[2]?.summary, "Show every step");
  assert.equal(by[3]?.summary, undefined);
  assert.equal(by[4]?.summary?.length, 160);
  assert.ok(by[4]?.summary?.endsWith("…"));
  assert.equal(by[5]?.summary, undefined);
});

test("a served card says when it merged, as its summary", () => {
  const done = boardOf({ issues: [], openPrs: [], closedPrs: [{ number: 5, title: "#5 — x", html_url: "https://github.com/o/r/pull/5", head: { ref: "cook/5-a" }, merged_at: "2026-11-26T11:35:00Z" }], now: NOW }).columns.find((c) => c.key === "served");
  assert.equal(done?.cards[0]?.summary, "Merged 25 min ago.");
});

test("a fire card the kitchen skips for its author says so; the publication alert, a writer's and an accepted one say nothing (#5577)", () => {
  const outsider = { author_association: "NONE", user: { login: "someone", type: "User" } };
  const by = cards(
    issue(1, ["fire", "prio:1"], outsider),
    issue(2, ["fire"], { ...outsider, title: "publier-app: v1.4.0 was not published, a build failed", user: { login: "github-actions[bot]", type: "Bot" } }),
    issue(3, ["fire"], { author_association: "OWNER" }),
    issue(4, ["fire", "accepted"], outsider),
    issue(5, [], outsider),
    issue(6, ["fire"], { ...outsider, title: "publier-app: the app was not published, a build failed or got no runner", user: { login: "github-actions[bot]", type: "Bot" } }),
  );
  assert.deepEqual(by[1]?.fact, { text: "Not taken: its author is not trusted", yellow: true });
  assert.deepEqual(by[1]?.facts?.[0], { text: "not taken: author not trusted", yellow: true });
  assert.deepEqual([2, 3, 4, 5, 6].map((n) => by[n]?.untrusted), [undefined, undefined, undefined, undefined, undefined]);
});

test("a card cooked on a named model says so in its tags, from its `engine:<id>:<model>` label; an engine label with no model adds none (#6734)", () => {
  const by = cards(issue(1, ["fire", "taken", "in-pass", "engine:endpoint:open-model"]), issue(2, ["fire", "taken", "in-pass", "engine:codex"]));
  const tags = (ticket: number) => withFacts([column("pass", by[ticket] as BoardCard)], new Set())[0]?.cards[0]?.facts?.map(({ text }) => text) ?? [];
  assert.equal(by[1]?.cookedOn, "open-model");
  assert.ok(tags(1).includes("cooked on open-model"), tags(1).join(", "));
  assert.ok(!tags(2).some((text) => text.startsWith("cooked on")), tags(2).join(", "));
});
