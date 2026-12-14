// @ts-check
// The board's card, in three sizes (docs/design.md, section 3): large when a human must act (cream, its action), medium when
// the ticket moves (card surface, its key fact), small for a record (a thin line, one context line). The size, the action and
// the one key fact come from the main process (board/card-facts.ts): this module only places them. Skin: `card.css`. It does
// not touch `document`: it receives what creates an element (a fake in the tests).

import { block } from "../../bricks.js";
import { roleMark } from "../role-mark/role-mark.js";

/** @typedef {import("../../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../role-mark/role-mark.js").AgentRole} AgentRole */
/** @typedef {{ openCard(card: BoardCard, element: any): void, openIssue(ticket: number): void, showCard(ticket: number): void }} CardGestures */

/** @param {Fabrique} doc @param {string} text @param {string} title @param {string} className @param {() => void} gesture */
const button = (doc, text, title, className, gesture) => {
  const made = block(doc, "button", text, className);
  made.title = title;
  made.addEventListener("click", gesture);
  return made;
};

/** @type {Record<NonNullable<BoardCard["kind"]>, string>} */
const KINDS = { idea: "Idea · later", bug: "Bug", need: "Product need", information: "Information" };
// A cooking card's plan, as its cook writes it: one line per step, its mark drawn in CSS (a check, a turning ring, a
// clock), its state said in words to whoever cannot see the mark.
/** @type {Record<import("../../../../../runtime/src/shared/cook-plan.ts").PlanStep["state"], string>} */
const STEPS = { done: "done", doing: "in progress", next: "next" };

// The agent that holds a card in a board column: a cook has a cooking card, the pass a card in pass, the manager a card in the Backlog (it is the one splitting and readying it). The other columns are held by no agent.
/** @type {Partial<Record<import("../../../board/kitchen-board.ts").BoardColumnKey, AgentRole>>} */
const HOLDERS = { backlog: "manager", cooking: "cook", pass: "pass" };
/** @param {string} column @returns {AgentRole | undefined} */
const holderOfColumn = (column) => HOLDERS[/** @type {keyof typeof HOLDERS} */ (column)];
/** @param {string} column */
export const holderOption = (column) => { const holder = holderOfColumn(column); return holder === undefined ? {} : { holder }; };

// `epic`: the short name of the card's epic, shown small on a large or medium card. `holder`: the agent holding the card; its mark
// stands in place of the word for the card's state (the word is the mark's label and hover title).
/** @param {Fabrique} doc @param {BoardCard} item @param {{ epic?: string, holder?: AgentRole, gestures: CardGestures }} options */
export function card(doc, item, { epic, holder, gestures }) {
  const size = item.size ?? "small";
  const made = doc.createElement("li");
  made.className = "board-card";
  made.dataset.size = size;
  made.dataset.ticket = String(item.ticket);
  if (item.epic !== undefined) made.dataset.epic = String(item.epic);
  const head = doc.createElement("div");
  head.className = "board-card-head";
  head.append(button(doc, `#${item.ticket}`, `open issue #${item.ticket} on GitHub`, "board-card-number mono", () => gestures.openIssue(item.ticket)));
  if (holder !== undefined) {
    made.dataset.holder = holder;
    head.append(roleMark(doc, holder));
  }
  if (size !== "small" && epic !== undefined) head.append(block(doc, "span", `epic · ${epic}`, "board-card-epic"));
  // The full title shows on hover, whatever the lines it is cut to.
  const title = button(doc, item.title, `${item.title} (open the sheet of #${item.ticket})`, "board-card-title", () => gestures.openCard(item, title));
  // A Backlog card opens with its kind: a mark with its own shape, then the word. An idea is quieter and dashed.
  if (item.kind !== undefined) {
    made.dataset.kind = item.kind;
    const mark = doc.createElement("div");
    mark.className = "board-card-kind";
    mark.append(block(doc, "span", "", "board-card-mark"), block(doc, "span", KINDS[item.kind]));
    made.append(mark);
  }
  made.append(head, title);
  // A card parked for someone other than the chef reads as waiting first: who, for what, until when. Its priority is only a
  // tag below, where it goes when it comes back.
  if (item.waiting !== undefined) {
    made.dataset.waiting = "";
    const wait = doc.createElement("div");
    wait.className = "board-card-waiting";
    wait.append(block(doc, "p", item.waiting.who === undefined ? "Waiting, not for you" : `Waiting for ${item.waiting.who}`, "board-card-waits"));
    if (item.waiting.what !== undefined) wait.append(block(doc, "p", item.waiting.what, "board-card-why"));
    wait.append(block(doc, "p", item.waiting.followUp === undefined ? "No follow-up date" : `Follow-up ${item.waiting.followUp}`, "board-card-follow-up"));
    made.append(wait);
  }
  // A Ready card whose last take failed says so first, and why, in the kitchen's words: never a silent wait.
  if (item.takeFailed !== undefined) {
    const failed = doc.createElement("div");
    failed.className = "board-card-waiting";
    failed.dataset.failed = "";
    failed.append(block(doc, "p", "▲ Take failed", "board-card-waits"), block(doc, "p", item.takeFailed, "board-card-why"));
    made.append(failed);
  }
  if (item.summary !== undefined) made.append(block(doc, "p", item.summary, "board-card-summary"));
  if (item.plan !== undefined) {
    const plan = doc.createElement("ol");
    plan.className = "board-card-plan";
    for (const step of item.plan) {
      const line = block(doc, "li", step.text);
      line.dataset.state = step.state;
      line.title = `${STEPS[step.state]}: ${step.text}`;
      line.prepend(block(doc, "span", "", "board-card-step"));
      plan.append(line);
    }
    made.append(plan);
  }
  // One row of small tags: every fact the card has (a yellow one carries a triangle), and what holds it back. A card with no
  // `facts` (awaiting others, a kept answer) shows its one fact as a line of words.
  const tags = doc.createElement("div");
  tags.className = "board-card-tags";
  for (const tag of item.facts ?? []) {
    const one = block(doc, "span", tag.text, "board-card-tag");
    if (tag.yellow === true) {
      one.dataset.yellow = "";
      one.prepend(block(doc, "span", "▲ "));
    }
    tags.append(one);
  }
  const held = item.waitsFor ?? [];
  if (held.length > 0) {
    const waits = block(doc, "span", "waits for ", "board-card-tag");
    waits.title = "the kitchen holds this card back until these tickets close";
    for (const [rank, n] of held.entries()) waits.append(...(rank === 0 ? [] : [", "]), button(doc, `#${n}`, `open issue #${n} on GitHub`, "board-card-number mono", () => gestures.openIssue(n)));
    tags.append(waits);
  }
  if (tags.children.length > 0) made.append(tags);
  else if (item.fact !== undefined) {
    const fact = block(doc, "p", item.fact.text, "board-card-line");
    if (item.fact.yellow === true) {
      fact.dataset.yellow = "";
      fact.prepend(block(doc, "span", "▲ "));
    }
    made.append(fact);
  }
  if (size === "large" && item.action !== undefined) made.append(button(doc, item.action, `go to the question of #${item.ticket}`, "board-card-action", () => gestures.showCard(item.ticket)));
  return made;
}
