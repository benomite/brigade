// @ts-check

import { created } from "../element/element.js";
import { roleMark } from "../role-mark/role-mark.js";
import { tokensBar } from "../tokens-by-role/tokens-by-role.js";

/** @typedef {import("../../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../role-mark/role-mark.js").AgentRole} AgentRole */
/** @typedef {{ openCard(card: BoardCard, element: any): void, openIssue(ticket: number): void, showCard(ticket: number): void }} CardGestures */

/**
 * @param {Fabrique} doc
 * @param {string} text
 * @param {string} title
 * @param {string} className
 * @param {() => void} gesture
 */
const button = (doc, text, title, className, gesture) => {
  const made = created(doc, "button", text, className);
  made.title = title;
  made.addEventListener("click", gesture);
  return made;
};

/** @type {Record<NonNullable<BoardCard["kind"]>, string>} */
const KINDS = { idea: "Idea · later", bug: "Bug", need: "Product need", information: "Information" };
/** @type {Record<import("../../../../../runtime/src/shared/cook-plan.ts").PlanStep["state"], string>} */
const STEPS = { done: "done", doing: "in progress", next: "next" };

/** @type {Partial<Record<import("../../../board/kitchen-board.ts").BoardColumnKey, AgentRole>>} */
const HOLDERS = { backlog: "manager", cooking: "cook", pass: "pass" };
/**
 * @param {string} column
 * @returns {AgentRole | undefined}
 */
const holderOfColumn = (column) => HOLDERS[/** @type {keyof typeof HOLDERS} */ (column)];
/** @param {string} column */
export const holderOption = (column) => { const holder = holderOfColumn(column); return holder === undefined ? {} : { holder }; };

/**
 * @param {Fabrique} doc
 * @param {BoardCard} item
 * @param {{ epic?: string, holder?: AgentRole, gestures: CardGestures }} options
 */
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
  if (size !== "small" && epic !== undefined) head.append(created(doc, "span", `epic · ${epic}`, "board-card-epic"));
  const title = button(doc, item.title, `${item.title} (open the sheet of #${item.ticket})`, "board-card-title", () => gestures.openCard(item, title));
  if (item.kind !== undefined) {
    made.dataset.kind = item.kind;
    const mark = doc.createElement("div");
    mark.className = "board-card-kind";
    mark.append(created(doc, "span", "", "board-card-mark"), created(doc, "span", KINDS[item.kind]));
    made.append(mark);
  }
  made.append(head, title);
  if (item.waiting !== undefined) {
    made.dataset.waiting = "";
    const wait = doc.createElement("div");
    wait.className = "board-card-waiting";
    wait.append(created(doc, "p", item.waiting.who === undefined ? "Waiting, not for you" : `Waiting for ${item.waiting.who}`, "board-card-waits"));
    if (item.waiting.what !== undefined) wait.append(created(doc, "p", item.waiting.what, "board-card-why"));
    wait.append(created(doc, "p", item.waiting.followUp === undefined ? "No follow-up date" : `Follow-up ${item.waiting.followUp}`, "board-card-follow-up"));
    made.append(wait);
  }
  if (item.takeFailed !== undefined) {
    const failed = doc.createElement("div");
    failed.className = "board-card-waiting";
    failed.dataset.failed = "";
    failed.append(created(doc, "p", "▲ Take failed", "board-card-waits"), created(doc, "p", item.takeFailed, "board-card-why"));
    made.append(failed);
  }
  if (item.summary !== undefined) made.append(created(doc, "p", item.summary, "board-card-summary"));
  if (item.plan !== undefined) {
    const plan = doc.createElement("ol");
    plan.className = "board-card-plan";
    for (const step of item.plan) {
      const line = created(doc, "li", step.text);
      line.dataset.state = step.state;
      line.title = `${STEPS[step.state]}: ${step.text}`;
      line.prepend(created(doc, "span", "", "board-card-step"));
      plan.append(line);
    }
    made.append(plan);
  }
  const tags = doc.createElement("div");
  tags.className = "board-card-tags";
  for (const tag of item.facts ?? []) {
    const one = created(doc, "span", tag.text, "board-card-tag");
    if (tag.yellow === true) {
      one.dataset.yellow = "";
      one.prepend(created(doc, "span", "▲ "));
    }
    tags.append(one);
  }
  const held = item.waitsFor ?? [];
  if (held.length > 0) {
    const waits = created(doc, "span", "waits for ", "board-card-tag");
    waits.title = "the kitchen holds this card back until these tickets close";
    for (const [rank, n] of held.entries()) waits.append(...(rank === 0 ? [] : [", "]), button(doc, `#${n}`, `open issue #${n} on GitHub`, "board-card-number mono", () => gestures.openIssue(n)));
    tags.append(waits);
  }
  if (tags.children.length > 0) made.append(tags);
  if (item.byRole !== undefined) made.append(tokensBar(doc, item.byRole));
  else if (item.fact !== undefined) {
    const fact = created(doc, "p", item.fact.text, "board-card-line");
    if (item.fact.yellow === true) {
      fact.dataset.yellow = "";
      fact.prepend(created(doc, "span", "▲ "));
    }
    made.append(fact);
  }
  if (size === "large" && item.action !== undefined) made.append(button(doc, item.action, `go to the question of #${item.ticket}`, "board-card-action", () => gestures.showCard(item.ticket)));
  return made;
}
