// A ticket whose take failed (#5611): its card is never in Cooking; in Ready it says the take failed and why, in the kitchen's
// words (runtime/src/supervision/take-failure.ts), until the kitchen says something else on the ticket.
import assert from "node:assert/strict";
import { test } from "node:test";
import { boardOfFacts, readKitchenBoard, type BoardCard, type KitchenBoard } from "../../src/board/kitchen-board.ts";
import type { AnswerGitHub, CallGitHub } from "../../src/account/board/client.ts";
import { card } from "../../src/vue/components/card/card.js";
import { takeFailedText } from "../../../runtime/src/shared/take-failed.ts";
import { Fake } from "../helpers/false-vue.ts";

const REPOSITORY = "chef/neuve";
const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
const issue = (number: number, labels: string[]) => ({ number, title: `Ticket ${number}`, html_url: `https://github.com/${REPOSITORY}/issues/${number}`, body: "What the ticket asks.", labels: labels.map((name) => ({ name })) });
const said = (body: string, author_association = "OWNER") => ({ event: "commented", body, author_association, created_at: "2026-12-10T11:00:00Z" });
const columnOf = (board: KitchenBoard, ticket: number) => board.columns.find((column) => column.cards.some((one) => one.ticket === ticket))?.key;
const cardOf = (board: KitchenBoard, ticket: number) => board.columns.flatMap((column) => column.cards).find((one) => one.ticket === ticket) as BoardCard;
const WHY = "the kitchen could not prepare the ticket's repository: fatal: empty string is not a valid pathspec";

test("a Ready card whose take failed says so and why, as its key fact, and crosses to the view whole; a later word of the kitchen ends it", async () => {
  const call: CallGitHub = async (path) => {
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok([issue(1, ["fire", "try:1"]), issue(2, ["fire", "try:1"]), issue(3, ["fire", "try:1"]), issue(4, ["fire", "taken"])]);
    if (/\/pulls\?state=/.test(path)) return ok([]);
    const timeline: Record<string, unknown[]> = {
      1: [{ event: "labeled", label: { name: "fire" }, created_at: "2026-12-10T10:00:00Z" }, said(takeFailedText(1, 3, WHY))],
      2: [said(takeFailedText(1, 3, WHY)), said("Sent back to a cook (try 1/3): the CI is red: tests")],
      3: [said(takeFailedText(1, 3, WHY), "NONE")],
      4: [said(takeFailedText(1, 3, WHY))],
    };
    const n = /\/issues\/(\d+)\/timeline/.exec(path)?.[1];
    if (n !== undefined) return ok(timeline[n] ?? []);
    if (/\/comments/.test(path)) return ok([]);
    return { status: 404, data: { message: "Not Found" } };
  };
  const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW });
  assert.equal(columnOf(board, 1), "ready");
  assert.equal(cardOf(board, 1).takeFailed, WHY);
  assert.deepEqual(cardOf(board, 1).fact, { text: `Take failed: ${WHY}`, yellow: true });
  assert.equal(cardOf(board, 2).takeFailed, undefined, "the kitchen said something else since");
  assert.equal(cardOf(board, 3).takeFailed, undefined, "a stranger's words are not the kitchen's");
  assert.equal(cardOf(board, 4).takeFailed, undefined, "a Cooking card has a cook");
  assert.equal(board.columns.find((column) => column.key === "cooking")?.cards.some((one) => one.takeFailed !== undefined), false);
  assert.equal(boardOfFacts(board).kitchenBoard?.columns.flatMap((column) => column.cards).find((one) => one.ticket === 1)?.takeFailed, WHY);
});

test("the card draws the failed take under its title, before its summary: `Take failed`, then why", () => {
  const doc = { createElement: (balise: string) => new Fake(balise) };
  const gestures = { openCard: () => undefined, openIssue: () => undefined, showCard: () => undefined };
  const one: BoardCard = { ticket: 1, title: "T", url: "", tries: 1, pr: null, size: "small", summary: "What the ticket asks.", takeFailed: WHY, facts: [{ text: "try 2 of 3" }] };
  const made = card(doc, one, { gestures }) as unknown as Fake;
  const classes = made.children.map((child) => (child as Fake).className);
  assert.ok(classes.indexOf("board-card-waiting") === classes.indexOf("board-card-title") + 1, classes.join(","));
  assert.ok(classes.indexOf("board-card-waiting") < classes.indexOf("board-card-summary"));
  const block = made.children.find((child) => (child as Fake).className === "board-card-waiting") as Fake;
  assert.equal(block.dataset.failed, "");
  assert.deepEqual(block.children.map((child) => (child as Fake).textContent), ["▲ Take failed", WHY]);
});
