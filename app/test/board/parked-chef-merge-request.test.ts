// The kitchen's request for the chef's merge (ticket 4878): its card shows the request without its marker, its Merge
// says the answer goes to the kitchen, and a park by the kitchen's manager, now prefixed with its role, is still read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parkedChefCard } from "../../src/board/parked-chef-github.ts";
import { cardOfChefOfTodo } from "../../src/card-todo.ts";

const said = (body: string) => ({ body, author_association: "OWNER", created_at: "2026-11-29T10:00:00Z" });
const REQUEST = "The pass approves PR #100, but it touches a risk zone (runtime/src/chef-approval.ts): it waits for the chef to merge it.\n\n<!-- brigade:merge-request pr=100 change=a777c7bb1475c354ebcdda84578a79d6c0b23118 -->";

test("the card of a merge request shows the request without its marker, and its Merge sends the answer to the kitchen, which merges", () => {
  const card = parkedChefCard([said(REQUEST)]);
  assert.deepEqual(card, { sorte: "parked-chef", texte: "The pass approves PR #100, but it touches a risk zone (runtime/src/chef-approval.ts): it waits for the chef to merge it.\n- [merge] Merge PR #100" });
  const todo = cardOfChefOfTodo(card);
  assert.deepEqual(todo?.choix.map(({ texte }) => texte), ["Merge PR #100"]);
  assert.match(todo?.choix[0]?.prix ?? "", /goes to the kitchen, which merges the PR if it is still the change you were shown/);
  assert.doesNotMatch(todo?.choix[0]?.prix ?? "", /the app merges/);
});

test("a park by the kitchen's manager, prefixed with its role, is the card's question", () => {
  assert.deepEqual(parkedChefCard([said("The kitchen's manager: Parked for the chef: one list per project, or one for all?")]), { sorte: "parked-chef", texte: "The kitchen's manager: Parked for the chef: one list per project, or one for all?" });
});

test("the one request of the kitchen (its marker names the judge, and `images=none` when its proof is the change alone) has the same card, without its marker (#5982)", () => {
  const request = `The pass approves PR #100, but it touches a risk zone (runtime/src/chef-approval.ts): it waits for the chef.\n\n<!-- brigade:review-request judge=chef pr=100 head=${"a".repeat(40)} images=none change=a777c7bb1475c354ebcdda84578a79d6c0b23118 -->`;
  assert.deepEqual(parkedChefCard([said(request)]), { sorte: "parked-chef", texte: "The pass approves PR #100, but it touches a risk zone (runtime/src/chef-approval.ts): it waits for the chef.\n- [merge] Merge PR #100" });
});
