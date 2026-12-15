// A card in WAITING (#5580): parked for someone other than the chef, it reads as waiting first — who, for what, the follow-up
// date — and its priority stays as a small tag, where it goes when it comes back; never `Urgent`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { waitingOf } from "../../src/board/card-waiting.ts";
import { boardOf, boardOfFacts, readKitchenBoard, type BoardCard, type KitchenBoard } from "../../src/board/kitchen-board.ts";
import { withFacts } from "../../src/board/card-facts.ts";
import type { AnswerGitHub, CallGitHub } from "../../src/account/board/client.ts";
import { card } from "../../src/vue/components/card/card.js";
import { Fake } from "../helpers/false-vue.ts";

const REPOSITORY = "chef/neuve";
const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const PARKED_AT = "2026-12-10T10:00:00Z";
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
const issue = (number: number, labels: string[]) => ({ number, title: `Ticket ${number}`, html_url: `https://github.com/${REPOSITORY}/issues/${number}`, body: "What the ticket asks.", labels: labels.map((name) => ({ name })) });
const cardOf = (board: KitchenBoard, ticket: number) => board.columns.flatMap((column) => column.cards).find((one) => one.ticket === ticket) as BoardCard;
const kitchen = (body: string) => ({ body, author_association: "OWNER" });

test("the wait is read from the kitchen's last trusted word that parked the ticket: who, for what, the follow-up date", () => {
  assert.deepEqual(waitingOf([kitchen("The kitchen's supervisor: Parked: for the cook of benomite/brigade: fix #5545 first; follow up on 2026-12-12")]), { who: "the cook of benomite/brigade", what: "fix #5545 first", followUp: "2026-12-12" });
  assert.deepEqual(waitingOf([kitchen("Parked for the supervisor: refused 3 times. Last reason: the test is red")]), { who: "the supervisor", what: "refused 3 times. Last reason: the test is red" });
  assert.deepEqual(waitingOf([kitchen("Parked for the supervisor by its cook: no browser on the station")]), { who: "the supervisor", what: "no browser on the station" });
  assert.deepEqual(waitingOf([kitchen("The kitchen's supervisor: Parked: blocked by benomite/brigade#5545 until 2026-12-11")]), { what: "blocked by benomite/brigade#5545", followUp: "2026-12-11" });
  assert.deepEqual(waitingOf([kitchen("Parked for the supervisor: old"), kitchen("Sent back to a cook: x"), { body: "Parked for the supervisor: a stranger", author_association: "NONE" }]), { who: "the supervisor", what: "old" }, "the last trusted parking word, never a stranger's");
  assert.deepEqual(waitingOf([kitchen("Parked for the chef: a question")]), {}, "a question for the chef is no wait for a third party");
  assert.deepEqual(waitingOf([]), {});
});

test("a parked card waits first: its fact is who it waits for, never Urgent, and its priority stays as `prio N when back`", () => {
  const board = boardOf({ issues: [issue(1, ["parked", "prio:0", "fire"]), issue(2, ["waiting", "prio:2"]), issue(3, ["prio:0", "fire"]), issue(4, ["parked:chef", "prio:0"])], openPrs: [], closedPrs: [], now: NOW });
  const waiting = cardOf(board, 1);
  assert.deepEqual(waiting.fact, { text: "Waiting, not for you" });
  assert.deepEqual(waiting.facts?.map(({ text }) => text), ["prio 0 when back"]);
  assert.deepEqual(cardOf(board, 2).facts?.map(({ text }) => text), ["prio 2 when back"], "the old WAITING label too");
  assert.deepEqual(cardOf(board, 3).fact, { text: "Urgent" }, "a card that is not waiting stays urgent");
  assert.equal(cardOf(board, 4).waiting, undefined, "a card parked for the chef waits for the chef: its action, not a third party");
  const [said] = withFacts([{ key: "parked", title: "Parked", cards: [{ ...waiting, waiting: { who: "the supervisor" } }] }], new Set());
  assert.deepEqual(said?.cards[0]?.fact, { text: "Waiting for the supervisor" });
});

test("a parked card reads its ticket's comments since a little before `parked` was put, and crosses to the view whole", async () => {
  const paths: string[] = [];
  const call: CallGitHub = async (path) => {
    paths.push(path);
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok([issue(5, ["parked", "prio:0"]), issue(6, ["fire"])]);
    if (/\/pulls\?state=/.test(path)) return ok([]);
    if (/\/issues\/\d+\/timeline/.test(path)) return ok([{ event: "labeled", label: { name: "parked" }, created_at: PARKED_AT }]);
    if (/\/issues\/5\/comments/.test(path)) return ok([kitchen("The kitchen's supervisor: Parked: for the cook of benomite/brigade: fix #5545; follow up on 2026-12-12")]);
    return { status: 404, data: { message: "Not Found" } };
  };
  const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW });
  assert.deepEqual(cardOf(board, 5).waiting, { who: "the cook of benomite/brigade", what: "fix #5545", followUp: "2026-12-12" });
  assert.deepEqual(cardOf(board, 5).fact, { text: "Waiting for the cook of benomite/brigade" });
  assert.deepEqual(paths.filter((path) => path.includes("/comments")), [`/repos/${REPOSITORY}/issues/5/comments?since=2026-12-10T09:50:00.000Z&per_page=100`], "only the parked card reads comments");
  assert.deepEqual(cardOfBoard(boardOfFacts(board).kitchenBoard, 5)?.waiting, cardOf(board, 5).waiting);
  assert.equal(cardOfBoard(boardOfFacts(board).kitchenBoard, 5)?.priority, 0);
});

const cardOfBoard = (board: KitchenBoard | undefined, ticket: number) => board?.columns.flatMap((column) => column.cards).find((one) => one.ticket === ticket);

test("the card draws the wait under its title, before its summary: who, for what, the follow-up; the priority only as a tag", () => {
  const doc = { createElement: (balise: string) => new Fake(balise) };
  const gestures = { openCard: () => undefined, openIssue: () => undefined, showCard: () => undefined };
  const one: BoardCard = { ticket: 5, title: "T", url: "", tries: 0, pr: null, size: "small", summary: "What the ticket asks.", urgent: true, priority: 0, waiting: { who: "the cook of benomite/brigade", what: "fix #5545" }, facts: [{ text: "prio 0 when back" }] };
  const made = card(doc, one, { gestures }) as unknown as Fake;
  const classes = made.children.map((child) => (child as Fake).className);
  assert.ok(classes.indexOf("board-card-waiting") === classes.indexOf("board-card-title") + 1, classes.join(","));
  assert.ok(classes.indexOf("board-card-waiting") < classes.indexOf("board-card-summary"));
  const of = (className: string) => made.children.find((child) => (child as Fake).className === className) as Fake;
  assert.deepEqual(of("board-card-waiting").children.map((child) => (child as Fake).textContent), ["Waiting for the cook of benomite/brigade", "fix #5545", "No follow-up date"]);
  assert.deepEqual(of("board-card-tags").children.map((child) => (child as Fake).textContent), ["prio 0 when back"]);
});
