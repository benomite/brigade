// The kitchen's one request to a human judge (#5983): whatever its proof and whatever form it was posted in, it has the same card, which only
// opens its view, shows the request without its marker, and waits for its judge. A park by the kitchen's manager is still a question.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parkedChefCard } from "../../src/board/parked-chef-github.ts";
import { cardOfChefOfTodo } from "../../src/card-todo.ts";
import { requestBody } from "../../../runtime/src/shared/design/decisions.ts";

const said = (body: string, id = 1) => ({ id, body, author_association: "OWNER", created_at: "2026-11-29T10:00:00Z" });
const WHY = "The pass approves PR #100, but it touches a risk zone (runtime/src/design/chef-approval.ts): it waits for the chef.";
const OLD = `${WHY}\n\n<!-- brigade:merge-request pr=100 change=a777c7bb1475c354ebcdda84578a79d6c0b23118 -->`;
const marker = (judge: string, images: string) => `<!-- brigade:review-request judge=${judge} pr=100 head=${"a".repeat(40)} images=${images} change=a777c7bb1475c354ebcdda84578a79d6c0b23118 -->`;

test("a request posted in the old form (`merge-request`) still shows, through the one card: no marker, no Merge choice, only its view", () => {
  const card = parkedChefCard([said(OLD)]);
  assert.deepEqual(card, { sorte: "parked-chef", design: "review", texte: `Review PR #100\n${WHY}` });
  const todo = cardOfChefOfTodo(card);
  assert.equal(todo?.design, "review");
  assert.deepEqual(todo?.choix, []);
  assert.equal(todo?.repondre, undefined);
});

test("the old design request (`design-review`) and the one request with images or none are the same card", () => {
  const images = "b".repeat(64);
  const old = `Parked for the chef: the pass approved PR #100, but the screens need the chef.\n<!-- brigade:design-review pr=100 head=${"a".repeat(40)} images=${images} change=abc -->`;
  assert.deepEqual(parkedChefCard([said(old)]), { sorte: "parked-chef", design: "review", texte: "Review PR #100\nParked for the chef: the pass approved PR #100, but the screens need the chef." });
  for (const shown of [images, "none"]) assert.deepEqual(parkedChefCard([said(`${WHY}\n${marker("chef", shown)}`)]), { sorte: "parked-chef", design: "review", texte: `Review PR #100\n${WHY}` }, shown);
});

test("a request to another human of the project names its judge: the card waits for them", () => {
  assert.deepEqual(parkedChefCard([said(`${WHY.replace("the chef", "alice")}\n${marker("alice", "none")}`)]), { sorte: "parked-chef", design: "review", juge: "alice", texte: `Review PR #100\n${WHY.replace("the chef", "alice")}` });
});

test("a park by the kitchen's manager, prefixed with its role, is the card's question", () => {
  assert.deepEqual(parkedChefCard([said("The kitchen's manager: Parked for the chef: one list per project, or one for all?")]), { sorte: "parked-chef", texte: "The kitchen's manager: Parked for the chef: one list per project, or one for all?" });
});

test("a review whose proof tool had no display says so on the card, in one line under its title, with the tool's reason (#6240)", () => {
  const reason = "No display to render this delivery, so no screenshot was taken; the chef checks it on screen: Godot needs a window:\nno DISPLAY here";
  const asked = requestBody({ kind: "review", pr: 100, head: "a".repeat(40), images: "none", change: "c0ffee" }, { screens: reason, risky: [], release: false });
  const lines = parkedChefCard([said(`${asked}\n\n${marker("chef", "none")}`)]).texte.split("\n");
  assert.deepEqual(lines, ["Review PR #100", "The pass approves PR #100, but it changes screens no display here could render: No display to render this delivery, so no screenshot was taken; the chef checks it on screen: Godot needs a window: no DISPLAY here: it waits for the chef."]);
});
