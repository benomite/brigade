// What a card gets beyond its labels (docs/app.md, "A card's size and its one key fact", #5277): the size and the one key fact
// are decided here, so the view only places the card.
import type { BoardCard, BoardColumn } from "./kitchen-board.ts";

const RANK = { large: 0, medium: 1, small: 2 } as const;
const MINUTE = 60_000;
const time = (ms: number): string => (ms < 60 * MINUTE ? `${Math.max(1, Math.round(ms / MINUTE))}m` : `${Math.floor(ms / (60 * MINUTE))}h ${Math.round((ms % (60 * MINUTE)) / MINUTE)}m`);

// The median of the served durations of the day, or null under 5 of them: no alert.
function medianOf(columns: readonly BoardColumn[]): number | null {
  const served = (columns.find(({ key }) => key === "served")?.cards ?? []).flatMap(({ durationMs }) => (durationMs === undefined ? [] : [durationMs])).sort((a, b) => a - b);
  return served.length < 5 ? null : ((served[Math.floor((served.length - 1) / 2)] as number) + (served[Math.floor(served.length / 2)] as number)) / 2;
}

// The first fact that applies, if any: a human action; the last try; longer than usual (Cooking and Pass only); urgent; the
// second try; the pull request and its lines; the time.
function factOf(card: BoardCard, column: BoardColumn["key"], median: number | null): BoardCard["fact"] {
  const changed = card.lines === undefined ? "" : `, +${card.lines.added} −${card.lines.removed}`;
  if (card.action !== undefined) return { text: card.action === "Review and merge" && card.pr !== null ? `PR #${card.pr.number}${changed}` : "Waits for you" };
  if (card.tries >= 2) return { text: "Last try, 3 of 3", yellow: true };
  if (median !== null && (column === "cooking" || column === "pass") && card.durationMs !== undefined && card.durationMs > 2 * median && card.durationMs > median + 15 * MINUTE) return { text: `${time(card.durationMs)}, longer than usual`, yellow: true };
  if (card.urgent === true) return { text: "Urgent" };
  if (card.tries === 1) return { text: "Try 2 of 3" };
  if (card.pr !== null) return { text: `PR #${card.pr.number}${changed}` };
  return card.durationMs === undefined ? undefined : { text: time(card.durationMs) };
}

// Each card's fact, and each column in order: large, then medium, then small; within a size, the kitchen's order stays.
export function withFacts(columns: readonly BoardColumn[]): BoardColumn[] {
  const median = medianOf(columns);
  return columns.map((column) => ({
    ...column,
    cards: column.cards
      .map(({ fact: _old, ...card }) => { const fact = factOf(card, column.key, median); return fact === undefined ? card : { ...card, fact }; })
      .sort((a, b) => RANK[a.size ?? "small"] - RANK[b.size ?? "small"]),
  }));
}

// The chef's design requests name their action; a card assigned to someone else is small, with no action.
export const withDesigns = (columns: readonly BoardColumn[], designs: ReadonlyMap<number, "review" | "sketches">, away: ReadonlySet<number>): BoardColumn[] =>
  withFacts(columns.map((column) => ({ ...column, cards: column.cards.map(({ action, ...card }) => (away.has(card.ticket) ? { ...card, size: "small" as const } : { ...card, ...(action === undefined ? {} : { action: designs.get(card.ticket) === undefined ? action : designs.get(card.ticket) === "review" ? "Approve screens" as const : "Choose a direction" as const }) })) })));
