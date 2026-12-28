// The open epics in the three groups of a project's page and the state line's facts, from the board alone.
import type { BoardCard, BoardEpic, KitchenBoard } from "./kitchen-board.ts";
export type EpicEntry = { epic: BoardEpic; cooks: number; humanToo: boolean; todo?: string; reason?: string; holder?: "manager" };
// `held`: nothing for the chef, the kitchen holds it, with why. `offTheRail`: not split and without `fire`, so no agent splits it.
// No group is named after a kanban column: "Parked" is only the label's column there.
export type EpicGroups = { moving: EpicEntry[]; waiting: EpicEntry[]; held: EpicEntry[]; offTheRail: BoardEpic[] };

// What the chef does for an epic: its own question or merge, else the first child that needs a human.
const todoOf = (epic: BoardEpic, cards: readonly BoardCard[]): string | undefined => {
  if (epic.forTheChef) return epic.pr === null ? `Answer the question · #${epic.number}` : `Review and merge · #${epic.pr.number}`;
  const human = epic.left.find((one) => one.why === "human");
  return human === undefined ? undefined : `${cards.find((card) => card.ticket === human.ticket)?.title ?? "Do what the ticket says"} · #${human.ticket}`;
};

const whatHoldsTheEpic = (epic: BoardEpic): string => {
  if (epic.isParked) return "parked";
  if (epic.left.length === 0) return "nothing left to cook";
  const on = [...new Set(epic.left.flatMap((one) => (one.on === undefined ? [] : [one.on])))];
  const counted = (why: "parked" | "idle", word: string) => { const n = epic.left.filter((one) => one.why === why).length; return n === 0 ? [] : [`${n} ${word}`]; };
  return [...(on.length === 0 ? [] : [`waits for ${on.map((n) => `#${n}`).join(", ")}`]), ...counted("parked", "parked"), ...counted("idle", "not ready")].join(" · ");
};

export function groupEpics(board: KitchenBoard): EpicGroups {
  const cards = board.columns.flatMap((column) => column.cards);
  const free = (epic: BoardEpic) => board.columns.find((column) => column.key === "ready")?.cards.filter((card) => card.epic === epic.number && card.waitsFor === undefined).length ?? 0;
  const groups: EpicGroups = { moving: [], waiting: [], held: [], offTheRail: [] };
  for (const epic of board.epics ?? []) {
    const todo = todoOf(epic, cards);
    const entry: EpicEntry = { epic, cooks: epic.cooking, humanToo: todo !== undefined, ...(todo === undefined ? {} : { todo }) };
    // The epic's own final PR is at the pass when it is open and waits for no chef (the chef's merge is a wait, not work).
    const moving = epic.cooking + epic.pass + free(epic) > 0 || (epic.pr !== null && !epic.forTheChef);
    if (moving) groups.moving.push(entry);
    else if (todo !== undefined) groups.waiting.push(entry);
    // Not split yet while an epic of its group is cooked: the kitchen set it aside (without `fire`), and splits it after that one.
    else if (epic.children === 0 && !epic.isParked && epic.waitsOn !== undefined) groups.held.push({ ...entry, reason: `waits for epic #${epic.waitsOn}` });
    else if (epic.children === 0 && !epic.isParked && epic.onTheRail !== true) groups.offTheRail.push(epic);
    else if (epic.children === 0 && !epic.isParked) groups.held.push({ ...entry, reason: "will be split into tickets", holder: "manager" });
    else groups.held.push({ ...entry, reason: whatHoldsTheEpic(epic) });
  }
  return groups;
}

// Of the day's reviews that change screens, those that reached the chef with their images and those without (review-images-github.ts).
export type ImagesShare = { shown: number; unseen: number };
export type StateLine = { cooks: number; lastMerge: { ticket: number; at: number } | null; readAt: number | null; stale: boolean; unread: boolean; main?: "green" | "checking" | "red"; images?: { shown: number; total: number } };

// `main` is what the reading of main's head says; nothing read, or no check, says nothing. A failed reading keeps the last state, stale.
// `images`: of the day's reviews that change screens, how many reached the chef with their images; none asked says nothing.
export function stateLine(board: KitchenBoard | null, readAt: number | null, failed: boolean, main?: "green" | "checking" | "red" | null, images?: ImagesShare): StateLine {
  if (board === null || readAt === null) return { cooks: 0, lastMerge: null, readAt: null, stale: false, unread: true };
  const served = board.columns.flatMap((column) => column.cards).filter((card): card is BoardCard & { mergedAt: number } => typeof card.mergedAt === "number");
  const last = served.reduce<(BoardCard & { mergedAt: number }) | null>((best, card) => (best === null || card.mergedAt > best.mergedAt ? card : best), null);
  const cooks = board.columns.find((column) => column.key === "cooking")?.cards.length ?? 0;
  return { cooks, lastMerge: last === null ? null : { ticket: last.ticket, at: last.mergedAt }, readAt, stale: failed, unread: false, ...(main ? { main } : {}), ...(images && images.shown + images.unseen > 0 ? { images: { shown: images.shown, total: images.shown + images.unseen } } : {}) };
}
