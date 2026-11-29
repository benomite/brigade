// @ts-check
// The kanban of a project on the new kitchen (ticket 4482): the six columns the main process reads from the GitHub labels alone
// (board/kitchen-board.ts) — Backlog, Ready, Cooking, Pass, Parked, Served —, drawn in place of the plan of the kitchen
// (kitchen/kitchen.js). A card is its voucher (components/slip): its number opens its issue, its title, its try count when a
// refusal was counted (`try:N`), how long it has been in its column (how long it took, when served), the lines its pull
// request adds and removes, and that pull request, which opens on GitHub. No station: the kitchen writes none on GitHub.
// This module does not touch `document`: it receives what creates an element — the view gives its own, the tests a fake.

import { cardWait } from "../components/card-wait/card-wait.js";
import { slip } from "../components/slip/slip.js";
import { pill } from "../components/pill/pill.js";

/** @typedef {import("../../board/kitchen-board.ts").KitchenBoard} KitchenBoard */
/** @typedef {import("../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {import("../../board/kitchen-board.ts").BoardEpic} BoardEpic */
/** @typedef {import("../components/pill/pill.js").State} State */
/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {{ openIssue(ticket: number): void, openPr(ticket: number): void }} BoardGestures */
/** @typedef {BoardGestures & { showCard(ticket: number): void }} EpicGestures */
/** @typedef {{ current: number | undefined }} Highlight */

/** @param {BoardCard} card */
const isRed = (card) => card.forTheChef === true;

// The tone and the state of each column: the colour never carries the information alone (components/pill).
/** @type {Record<string, { ton: string, etat?: State }>} */
const LOOK = {
  backlog: { ton: "gris" },
  ready: { ton: "gris", etat: "queued" },
  cooking: { ton: "bleu", etat: "taken" },
  pass: { ton: "jaune", etat: "pass" },
  parked: { ton: "orange", etat: "waiting" },
  served: { ton: "vert", etat: "served" },
};
// The kitchen's limit: the third refusal parks the ticket for the chef (runtime/src/kitchen/decide.ts, `TRIES_MAX`).
const TRIES_MAX = 3;
/** @type {Record<string, string>} */
const EMPTY = {
  backlog: "no ticket in the backlog",
  ready: "no ticket is ready",
  cooking: "no cook at work",
  pass: "no delivery waits for the pass",
  parked: "no ticket is parked",
  served: "nothing served in the last 24 h",
};

// A duration, short: "<1 min", "42 min", "3 h", "2 d".
/** @param {number} ms */
export const shortDuration = (ms) => {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1 min";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} d`;
};

/** @param {Fabrique} doc @param {string} balise @param {string} text */
const block = (doc, balise, text) => {
  const made = doc.createElement(balise);
  made.textContent = text;
  return made;
};

/** @param {Fabrique} doc @param {string} text @param {string} title @param {() => void} gesture */
const link = (doc, text, title, gesture) => {
  const made = block(doc, "button", text);
  made.title = title;
  made.addEventListener("click", gesture);
  return made;
};

// An epic's title without its prefix (`Epic: `, `#N — `), cut short enough for a card's line.
/** @param {string} title */
const shortTitle = (title) => {
  const bare = title.replace(/^epic\s*[:—-]\s*/i, "").replace(/^#\d+\s*[—-]\s*/, "");
  return bare.length > 28 ? `${bare.slice(0, 27)}…` : bare;
};

// One card: its number, which opens its issue; its title; its tries and its pull request on one line, when it has either.
/** @param {Fabrique} doc @param {BoardCard} card @param {string} column @param {BoardGestures} gestures @param {Map<number, BoardEpic>} epics */
function boardCard(doc, card, column, gestures, epics) {
  const number = link(doc, `#${card.ticket}`, `open issue #${card.ticket} on GitHub`, () => gestures.openIssue(card.ticket));
  number.className = "ticket mono";
  // A card parked for the chef is red, as on the old rail (ticket 3458): the same card as `cardWait` draws there.
  const voucher = card.forTheChef === true ? cardWait(doc, { numero: number }) : slip(doc, { numero: number });
  voucher.dataset.ticket = String(card.ticket);
  voucher.append(block(doc, "strong", card.title));
  const said = [];
  // A child names its epic (ticket 4827): its short title, and in Served, that it is not released until the epic reaches main.
  if (card.epic !== undefined) {
    voucher.dataset.epic = String(card.epic);
    const named = epics.get(card.epic);
    const epic = block(doc, "span", named === undefined ? `epic #${card.epic}` : `epic · ${shortTitle(named.title)}`);
    epic.className = "epopee-de-carte mono";
    epic.title = named === undefined ? `child of epic #${card.epic}` : `child of epic #${card.epic}: ${named.title}`;
    said.push(epic);
    if (card.notReleased === true) {
      const held = block(doc, "span", "not released yet");
      held.className = "pas-livre-du-kanban mono";
      held.title = `merged on epic/${card.epic}: released when the epic reaches main`;
      said.push(held);
    }
  }
  if (card.waitsFor !== undefined && card.waitsFor.length > 0) {
    // What the kitchen holds this card back for (#4837): the open tickets it waits for, each a link to its issue.
    const waits = block(doc, "span", "waits for ");
    waits.dataset.attente = "";
    waits.title = "the kitchen holds this card back until these tickets close";
    for (const [rank, n] of card.waitsFor.entries()) waits.append(...(rank === 0 ? [] : [block(doc, "span", ", ")]), link(doc, `#${n}`, `open issue #${n} on GitHub`, () => gestures.openIssue(n)));
    said.push(waits);
  }
  if (column === "parked") said.push(block(doc, "span", card.forTheChef === true ? "parked for the chef" : "parked"));
  if (card.tries > 0) {
    const tries = block(doc, "span", `try ${card.tries}/${TRIES_MAX}`);
    tries.className = "essais-du-kanban mono";
    tries.title = `${card.tries} ${card.tries === 1 ? "refusal" : "refusals"} so far (\`try:${card.tries}\`): at ${TRIES_MAX}, the kitchen parks it for the chef`;
    said.push(tries);
  }
  if (card.durationMs !== undefined) {
    const time = block(doc, "span", column === "served" ? `took ${shortDuration(card.durationMs)}` : shortDuration(card.durationMs));
    time.className = "duree-du-kanban mono";
    time.title = column === "served" ? "from the cook taking it to the merge" : "time since it entered this column (its label's date on GitHub)";
    said.push(time);
  }
  if (card.lines !== undefined) {
    const lines = block(doc, "span", `+${card.lines.added} / \u2212${card.lines.removed}`);
    lines.className = "lignes-du-kanban mono";
    lines.title = "lines its pull request adds and removes";
    said.push(lines);
  }
  if (card.pr !== null) {
    const pr = link(doc, `PR #${card.pr.number}`, `open pull request #${card.pr.number} on GitHub`, () => gestures.openPr(card.ticket));
    pr.className = "lien-de-ligne mono";
    said.push(pr);
  }
  if (said.length > 0) {
    const line = doc.createElement("p");
    line.className = "ligne-carte";
    for (const [rank, one] of said.entries()) line.append(...(rank === 0 ? [one] : [block(doc, "span", " · "), one]));
    voucher.append(line);
  }
  return voucher;
}

// The grid of the six columns, in the order the reading gives them.
/** @param {Fabrique} doc @param {KitchenBoard} board @param {BoardGestures} gestures */
export function kitchenBoardGrid(doc, board, gestures) {
  const epics = new Map((board.epics ?? []).map((epic) => [epic.number, epic]));
  const grid = doc.createElement("div");
  grid.className = "colonnes kanban-de-la-cuisine";
  grid.append(
    ...board.columns.map(({ key, title, cards }) => {
      const { ton: your, etat: state } = LOOK[key] ?? { ton: "gris" };
      const column = doc.createElement("section");
      column.className = "colonne";
      column.dataset.ton = your;
      column.dataset.colonne = title;
      if (key === "served") column.dataset.defile = "";
      // As on the old rail (vue.js): a red card marks its column, and a column with a card for the chef is in view when the board opens.
      const red = cards.some(isRed);
      if (red) column.dataset.attend = "";
      if (red) column.dataset.actif = "";
      const head = doc.createElement("h4");
      head.append(pill(doc, state, title), block(doc, "span", String(cards.length)));
      column.append(head);
      if (cards.length === 0) column.append(block(doc, "p", EMPTY[key] ?? "no ticket"));
      else {
        const list = doc.createElement("ol");
        list.append(...[...cards.filter(isRed), ...cards.filter((card) => !isRed(card))].map((card) => boardCard(doc, card, key, gestures, epics)));
        column.append(list);
      }
      return column;
    }),
  );
  return grid;
}

// The cards of the epic `current` are marked, and its line; nothing is hidden and nothing is counted again (ticket 4827).
/** @param {any} grid @param {any} lines @param {number | undefined} current */
function mark(grid, lines, current) {
  for (const column of grid.children) for (const list of column.children) if (list.balise === "ol") for (const one of list.children) {
    if (current !== undefined && one.dataset.epic === String(current)) one.dataset.surligne = "";
    else delete one.dataset.surligne;
  }
  for (const line of lines.children) {
    line.ariaPressed = String(current !== undefined && line.dataset.epic === String(current));
    if (line.ariaPressed === "true") line.dataset.surligne = "";
    else delete line.dataset.surligne;
  }
}

// What an epic's line says after its progress (ticket 4835). The counters add up with `done` to the total and a zero is not
// shown; when no child is ready, cooking or in the pass, it says what the children left wait for instead.
/** @param {BoardEpic} epic */
export function epicCounts(epic) {
  if (epic.children === 0) return epic.forTheChef || epic.isParked ? "parked" : "not split yet";
  const left = [...epic.left].sort((a, b) => a.ticket - b.ticket);
  if (epic.ready + epic.cooking + epic.pass === 0 && left.length > 0) {
    if (left.length <= 2) {
      const reasons = { human: "needs a human", depends: "waits for", parked: "is parked", idle: "waits its turn" };
      return `${left.length} left: ${left.map(({ ticket, why, on }) => `#${ticket} ${reasons[why]}${why === "depends" ? ` #${on}` : ""}`).join(", ")}`;
    }
    const per = (/** @type {string} */ why) => left.filter((one) => one.why === why).length;
    /** @type {[number, string][]} */
    const parts = [[per("human"), "need a human"], [per("depends"), "wait for another ticket"], [per("parked"), "parked"], [per("idle"), "wait their turn"]];
    return `${left.length} left: ${parts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`).join(", ")}`;
  }
  /** @type {[number, string][]} */
  const parts = [[epic.backlog, "in the backlog"], [epic.ready, "ready"], [epic.cooking, "cooking"], [epic.pass, "in the pass"], [epic.parked, "parked"]];
  return parts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}`).join(" · ");
}

// Above the columns, one compact line per open epic: its title, `done/total`, how many are ready, cooking, in the pass and
// parked, whether its pull request is open (and its "What changes for the user"), and its TODO card when it waits for the
// chef. A click on the line highlights the epic's cards in `grid`, a second one clears it; `highlight` keeps it across redraws.
// Nothing when no epic is open: the board is what it was.
/** @param {Fabrique} doc @param {KitchenBoard} board @param {any} grid @param {EpicGestures} gestures @param {Highlight} highlight */
export function epicLines(doc, board, grid, gestures, highlight) {
  const epics = board.epics ?? [];
  if (epics.length === 0) {
    highlight.current = undefined;
    return undefined;
  }
  if (!epics.some(({ number }) => number === highlight.current)) highlight.current = undefined;
  const lines = doc.createElement("ul");
  lines.className = "epopees-du-kanban";
  lines.append(
    ...epics.map((epic) => {
      const line = doc.createElement("li");
      line.className = "epopee";
      line.dataset.epic = String(epic.number);
      const name = link(doc, shortTitle(epic.title), `highlight the cards of epic #${epic.number}: ${epic.title}`, () => {
        highlight.current = highlight.current === epic.number ? undefined : epic.number;
        mark(grid, lines, highlight.current);
      });
      name.className = "epopee-titre";
      line.append(block(doc, "span", `#${epic.number}`), name);
      // With no child there is no progress to show: no `0/0`, the line says why (ticket 4835).
      if (epic.children > 0) {
        const progress = block(doc, "span", `${epic.done}/${epic.children}`);
        progress.className = "epopee-avance mono";
        progress.title = `${epic.done} of ${epic.children} children done`;
        line.append(progress);
      }
      const counts = block(doc, "span", epicCounts(epic));
      counts.className = "epopee-comptes";
      line.append(counts);
      if (epic.pr !== null) {
        const open = block(doc, "span", `PR #${epic.pr.number} open`);
        open.className = "epopee-pr mono";
        const changes = link(doc, "What changes for the user", `open the pull request of epic #${epic.number}: the pass writes "What changes for the user" in its body`, () => gestures.openPr(epic.number));
        changes.className = "epopee-lien";
        line.append(open, changes);
      }
      if (epic.forTheChef) {
        const todo = link(doc, "TODO card", `go to the card of epic #${epic.number}, which waits for you`, () => gestures.showCard(epic.number));
        todo.className = "epopee-lien";
        line.append(todo);
      }
      return line;
    }),
  );
  mark(grid, lines, highlight.current);
  return lines;
}
