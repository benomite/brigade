// @ts-check
// The kanban of a project on the new kitchen: the six columns the main process reads from the GitHub labels alone
// (board/kitchen-board.ts) — Backlog, Ready, Cooking, Pass, Parked, Served —, drawn in place of the plan of the kitchen
// (kitchen/kitchen.js). The columns have no color; a card is components/card, placed in the order the main process gives.
// No station: the kitchen writes none. This module does not touch `document`: it receives what creates an element — the
// view gives its own, the tests a fake.

import { card } from "../components/card/card.js";

/** @typedef {import("../../board/kitchen-board.ts").KitchenBoard} KitchenBoard */
/** @typedef {import("../../board/kitchen-board.ts").BoardCard} BoardCard */
/** @typedef {import("../../board/kitchen-board.ts").BoardEpic} BoardEpic */
/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../components/card/card.js").CardGestures} BoardGestures */
/** @typedef {{ openIssue(ticket: number): void, openPr(ticket: number): void, showCard(ticket: number): void }} EpicGestures */
/** @typedef {{ current: number | undefined }} Highlight */

/** @type {Record<string, string>} */
const EMPTY = {
  backlog: "no ticket in the backlog",
  ready: "no ticket is ready",
  cooking: "no cook at work",
  pass: "no delivery waits for the pass",
  parked: "no ticket is parked",
  served: "nothing served in the last 24 h",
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

/** @param {string} title */
const shortTitle = (title) => {
  const bare = title.replace(/^epic\s*[:—-]\s*/i, "").replace(/^#\d+\s*[—-]\s*/, "");
  return bare.length > 28 ? `${bare.slice(0, 27)}…` : bare;
};

/** @param {Fabrique} doc @param {KitchenBoard} board @param {BoardGestures} gestures */
export function kitchenBoardGrid(doc, board, gestures) {
  const epics = new Map((board.epics ?? []).map((epic) => [epic.number, epic]));
  const place = (/** @type {BoardCard} */ one) => card(doc, one, { gestures, ...(one.epic === undefined || !epics.has(one.epic) ? {} : { epic: shortTitle(/** @type {BoardEpic} */ (epics.get(one.epic)).title) }) });
  const grid = doc.createElement("div");
  grid.className = "colonnes kanban-de-la-cuisine";
  grid.append(
    ...board.columns.map(({ key, title, cards }) => {
      const column = doc.createElement("section");
      column.className = "colonne";
      column.dataset.colonne = title;
      if (key === "served") column.dataset.defile = "";
      const head = doc.createElement("h4");
      head.append(block(doc, "span", title), block(doc, "span", String(cards.length)));
      column.append(head);
      if (cards.length === 0) column.append(block(doc, "p", EMPTY[key] ?? "no ticket"));
      else {
        // Served has one subheading: what merged on an epic's branch and is not released yet.
        const held = cards.filter(({ notReleased }) => notReleased === true);
        const list = doc.createElement("ol");
        list.append(...cards.filter((one) => !held.includes(one)).map(place));
        if (held.length > 0) {
          const subheading = block(doc, "li", `Not released yet · ${held.length}`);
          subheading.className = "board-subheading";
          list.append(subheading, ...held.map(place));
        }
        column.append(list);
      }
      return column;
    }),
  );
  return grid;
}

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
