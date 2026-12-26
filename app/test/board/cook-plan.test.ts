// A cook's plan on its card (#4052): the kitchen keeps it in one comment of its own on the ticket (runtime/src/kitchen/cook-plan.ts);
// a Cooking card reads its ticket's comments since the take, and draws the steps: done, in progress, next.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { boardOfFacts, readKitchenBoard, type BoardCard, type KitchenBoard } from "../../src/board/kitchen-board.ts";
import type { AnswerGitHub, CallGitHub } from "../../src/account/board/client.ts";
import { readConditional } from "../../src/board/rail-github.ts";
import { planComment, type PlanStep } from "../../../runtime/src/shared/cook-plan.ts";
import { kitchenBoardGrid } from "../../src/vue/kitchen-board/kitchen-board.js";
import { narrowBoard } from "../../src/vue/project/narrow/narrow.js";
import { Fake } from "../helpers/false-vue.ts";

const REPOSITORY = "chef/neuve";
const NOW = Date.parse("2026-12-08T12:00:00.000Z");
const TAKEN_AT = "2026-12-08T11:40:00Z";
const STEPS: PlanStep[] = [{ text: "Read the ticket", state: "done" }, { text: "Write the test", state: "doing" }, { text: "Commit", state: "next" }];
const ok = (data: unknown): AnswerGitHub => ({ status: 200, data });
const issue = (number: number, labels: string[]) => ({ number, title: `Ticket ${number}`, html_url: `https://github.com/${REPOSITORY}/issues/${number}`, body: "", labels: labels.map((name) => ({ name })) });
const cardOf = (board: KitchenBoard, ticket: number) => board.columns.flatMap((column) => column.cards).find((one) => one.ticket === ticket) as BoardCard;

function fakeGitHub(comments: () => object[]) {
  const paths: string[] = [];
  const call: CallGitHub = async (path, headers = {}) => {
    paths.push(path);
    if (path.startsWith(`/repos/${REPOSITORY}/issues?state=open`)) return ok([issue(2, ["fire"]), issue(3, ["fire", "taken"]), issue(4, ["fire", "in-pass"])]);
    if (/\/pulls\?state=/.test(path)) return ok([]);
    if (/\/issues\/\d+\/timeline/.test(path)) return ok([{ event: "labeled", label: { name: "taken" }, created_at: TAKEN_AT }, { event: "labeled", label: { name: "in-pass" }, created_at: TAKEN_AT }]);
    if (/\/issues\/\d+\/comments/.test(path)) {
      const etag = `"${JSON.stringify(comments())}"`;
      return headers["If-None-Match"] === etag ? { status: 304, data: "", etag } : { status: 200, data: comments(), etag };
    }
    return { status: 404, data: { message: "Not Found" } };
  };
  return { call, paths };
}

test("a Cooking card reads its ticket's comments since the take, and shows the kitchen's last plan; other cards read none", async () => {
  let comments: object[] = [
    { body: planComment([{ text: "old", state: "doing" }]), author_association: "OWNER" },
    { body: planComment(STEPS), author_association: "OWNER" },
    { body: planComment([{ text: "a stranger's plan", state: "done" }]), author_association: "NONE" },
  ];
  const github = fakeGitHub(() => comments);
  const { board } = await readKitchenBoard({ depot: REPOSITORY, appeler: github.call, now: NOW });
  assert.deepEqual(cardOf(board, 3).plan, STEPS);
  assert.deepEqual(github.paths.filter((path) => path.includes("/comments")), [`/repos/${REPOSITORY}/issues/3/comments?since=2026-12-08T11:40:00.000Z&per_page=100`]);
  assert.equal(cardOf(board, 2).plan, undefined);
  assert.equal(cardOf(board, 4).plan, undefined);
  comments = [{ body: "Sent back to a cook: no plan here", author_association: "OWNER" }];
  const { board: without } = await readKitchenBoard({ depot: REPOSITORY, appeler: github.call, now: NOW });
  assert.equal(cardOf(without, 3).plan, undefined, "a cook that wrote no plan shows none");
});

test("read again while the plan is the same, the comments cost a 304, which GitHub does not count", async () => {
  let comments: object[] = [{ body: planComment(STEPS), author_association: "OWNER" }];
  const statuses: number[] = [];
  const github = fakeGitHub(() => comments);
  const memory = new Map();
  const call = readConditional(async (path, headers) => {
    const answer = await github.call(path, headers);
    if (path.includes("/comments")) statuses.push(answer.status);
    return answer;
  }, memory);
  const kept = new Map();
  await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW, kept });
  const again = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW + 60_000, kept });
  assert.deepEqual(cardOf(again.board, 3).plan, STEPS);
  comments = [{ body: planComment([{ text: "Read the ticket", state: "done" }, { text: "Write the test", state: "done" }, { text: "Commit", state: "doing" }]), author_association: "OWNER" }];
  const moved = await readKitchenBoard({ depot: REPOSITORY, appeler: call, now: NOW + 120_000, kept });
  assert.equal(cardOf(moved.board, 3).plan?.[2]?.state, "doing");
  assert.deepEqual(statuses, [200, 304, 200]);
});

test("the plan crosses from the main process to the view whole, or not at all", () => {
  const board = (plan: unknown) => ({ columns: ["backlog", "ready", "cooking", "pass", "parked", "served"].map((key) => ({ key, title: key, cards: key === "cooking" ? [{ ticket: 3, title: "T", url: "u", tries: 0, pr: null, plan }] : [] })) });
  const read = (plan: unknown) => boardOfFacts(board(plan)).kitchenBoard?.columns[2]?.cards[0]?.plan;
  assert.deepEqual(read(STEPS), STEPS);
  assert.equal(read([{ text: "x", state: "maybe" }]), undefined);
  assert.equal(read([]), undefined);
  assert.equal(read("PLAN:"), undefined);
});

const doc = { createElement: (balise: string) => new Fake(balise) };
const gestures = { openIssue: () => undefined, openCard: () => undefined, showCard: () => undefined };
const cooking: BoardCard = { ticket: 3, title: "Ticket 3", url: "u", tries: 0, pr: null, size: "medium", plan: STEPS };
const shown: KitchenBoard = { columns: ["backlog", "ready", "cooking", "pass", "parked", "served"].map((key) => ({ key: key as never, title: key, cards: key === "cooking" ? [cooking] : [] })) };
const planOf = (root: Fake) => root.dessous("ol").find((one) => one.className === "board-card-plan") as Fake;

test("the card draws one line per step, its state on the line and said in words, on the board and on the phone", () => {
  for (const root of [kitchenBoardGrid(doc, shown, gestures), narrowBoard(doc, shown, gestures, { selected: "cooking", select: () => undefined })] as unknown as Fake[]) {
    const plan = planOf(root);
    assert.ok(plan !== undefined);
    assert.deepEqual(plan.children.map((line) => [line.textContent, line.dataset.state, line.title]), [
      ["Read the ticket", "done", "done: Read the ticket"],
      ["Write the test", "doing", "in progress: Write the test"],
      ["Commit", "next", "next: Commit"],
    ]);
    assert.ok(plan.children.every((line) => line.children[0]?.className === "board-card-step"));
  }
  const bare = kitchenBoardGrid(doc, { columns: shown.columns.map((column) => ({ ...column, cards: column.cards.map(({ plan: _plan, ...one }) => one) })) }, gestures) as unknown as Fake;
  assert.equal(planOf(bare), undefined, "no plan, no list");
});

test("the marks are neutral, a check, a turning ring and a clock, and the ring stops for those who ask for less motion", () => {
  const css = readFileSync(join(import.meta.dirname, "../../src/vue/components/card/card.css"), "utf8");
  for (const state of ["done", "doing", "next"]) assert.match(css, new RegExp(`\\.board-card-plan li\\[data-state="${state}"\\] \\.board-card-step(::after)? \\{[^}]*border: [^;]*currentColor`));
  assert.match(css, /data-state="doing"\] \.board-card-step \{[^}]*animation: board-card-step-turns/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \.board-card-plan li\[data-state="doing"\] \.board-card-step \{ animation: none; \} \}/);
  assert.doesNotMatch(css.slice(css.indexOf(".board-card-plan")), /--(jaune|rouge|vert|human|accent)/, "no state color on a board card");
  const narrow = readFileSync(join(import.meta.dirname, "../../src/vue/project/narrow/narrow.css"), "utf8");
  assert.match(narrow, /\.cartes-de-colonne \.board-card :is\([^)]*\.board-card-plan[^)]*\) \{ font-size: var\(--taille-corps\); \}/, "on a phone, a step is a 13px context line");
});
