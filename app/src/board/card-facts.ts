// What a card gets beyond its labels (docs/app.md, "A card's size and its one key fact"): the size and the one key fact
// are decided here, so the view only places the card.
import type { BoardCard, BoardColumn, CardTag } from "./kitchen-board.ts";
const RANK = { large: 0, medium: 1, small: 2 } as const;
const MINUTE = 60_000;
const time = (ms: number): string => (ms < 60 * MINUTE ? `${Math.max(1, Math.round(ms / MINUTE))}m` : `${Math.floor(ms / (60 * MINUTE))}h ${Math.round((ms % (60 * MINUTE)) / MINUTE)}m`);

const tokensText = (tokens: number): string => (tokens >= 1_000_000 ? `${(tokens / 1_000_000).toFixed(1)}M` : tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens));

export const tokensTag = (tokens: number): string => `${tokensText(tokens)} tokens`;

// The median of the durations of the tickets served in the last 24 hours (`today`; a child merged on its epic long ago is not one), or null under 5 of them: no alert.
function medianOf(columns: readonly BoardColumn[], today: ReadonlySet<number>): number | null {
  const served = (columns.find(({ key }) => key === "served")?.cards ?? []).flatMap(({ ticket, durationMs }) => (durationMs === undefined || !today.has(ticket) ? [] : [durationMs])).sort((a, b) => a - b);
  return served.length < 5 ? null : ((served[Math.floor((served.length - 1) / 2)] as number) + (served[Math.floor(served.length / 2)] as number)) / 2;
}

// The first fact that applies, if any: a human action; what a parked card waits for (never its urgency); a ready ticket the kitchen skips for its author; why its last take failed; the last try; longer than usual (Cooking and Pass only); urgent; the
// second try; the pull request and its lines; the time.
function factOf(card: BoardCard, column: BoardColumn["key"], median: number | null): BoardCard["fact"] {
  const changed = card.lines === undefined ? "" : `, +${card.lines.added} −${card.lines.removed}`;
  if (card.action !== undefined) return { text: card.action === "Review and merge" && card.pr !== null ? `PR #${card.pr.number}${changed}` : "Waits for you" };
  if (card.waiting !== undefined) return { text: card.waiting.who === undefined ? "Waiting, not for you" : `Waiting for ${card.waiting.who}` };
  if (card.untrusted === true) return { text: "Not taken: its author is not trusted", yellow: true };
  if (card.takeFailed !== undefined) return { text: `Take failed: ${card.takeFailed}`, yellow: true };
  if (card.tries >= 2) return { text: "Last try, 3 of 3", yellow: true };
  if (median !== null && (column === "cooking" || column === "pass") && card.durationMs !== undefined && card.durationMs > 2 * median && card.durationMs > median + 15 * MINUTE) return { text: `${time(card.durationMs)}, longer than usual`, yellow: true };
  if (card.urgent === true) return { text: "Urgent" };
  if (card.tries === 1) return { text: "Try 2 of 3" };
  if (card.pr !== null) return { text: `PR #${card.pr.number}${changed}` };
  return card.durationMs === undefined ? undefined : { text: time(card.durationMs) };
}

// Every fact the card has, as small tags in one row: an author the kitchen does not trust, the time in its column (not in Served: a record), the pull request
// and its lines, the try, urgent (on a waiting card, its priority when it comes back), longer than usual. What holds a card back (`waits for #N`) is drawn by the view, from `waitsFor`.
function tagsOf(card: BoardCard, column: BoardColumn["key"], median: number | null): CardTag[] {
  const days = card.durationMs !== undefined && card.durationMs >= 48 * 60 * MINUTE;
  const slow = median !== null && (column === "cooking" || column === "pass") && card.durationMs !== undefined && card.durationMs > 2 * median && card.durationMs > median + 15 * MINUTE;
  return [
    ...(card.untrusted === true ? [{ text: "not taken: author not trusted", yellow: true as const }] : []),
    ...(card.durationMs === undefined || column === "served" ? [] : [{ text: `${days ? `${Math.floor((card.durationMs as number) / (24 * 60 * MINUTE))}d` : time(card.durationMs).replace(/ 0m$/, "")} in column` }]),
    ...(card.pr === null ? [] : [{ text: `PR #${card.pr.number}` }]),
    ...(card.pr === null || card.lines === undefined ? [] : [{ text: `+${card.lines.added} −${card.lines.removed}` }]),
    ...(card.tries >= 2 ? [{ text: "last try · 3 of 3", yellow: true as const }] : card.tries === 1 ? [{ text: "try 2 of 3" }] : []),
    ...(card.tokens === undefined ? [] : [{ text: tokensTag(card.tokens) }]),
    ...(card.waiting !== undefined ? (card.priority === undefined ? [] : [{ text: `prio ${card.priority} when back` }]) : card.urgent === true ? [{ text: "urgent" }] : []),
    ...(slow ? [{ text: "longer than usual", yellow: true as const }] : []),
  ];
}

// Each column in order: large, then medium, then small; within a size, the kitchen's order stays.
const inOrder = (columns: readonly BoardColumn[]): BoardColumn[] => columns.map((column) => ({ ...column, cards: [...column.cards].sort((a, b) => RANK[a.size ?? "small"] - RANK[b.size ?? "small"]) }));

export function withFacts(columns: readonly BoardColumn[], today: ReadonlySet<number>): BoardColumn[] {
  const median = medianOf(columns, today);
  return inOrder(columns.map((column) => ({
    ...column,
    cards: column.cards.map(({ fact: _old, facts: _tags, ...card }) => { const fact = factOf(card, column.key, median); const facts = tagsOf(card, column.key, median); return { ...card, ...(fact === undefined ? {} : { fact }), facts }; }),
  })));
}

// The chef's design requests name their action; a card assigned to someone else is small, with no action and the fact it
// has without one (its median alert is not recomputed: it never had a chance at one while it waited for a human).
const awayCard = ({ action: _action, fact: _old, facts: _tags, ...card }: BoardCard, column: BoardColumn["key"]): BoardCard => { const fact = factOf(card, column, null); return { ...card, size: "small", facts: tagsOf(card, column, null), ...(fact === undefined ? {} : { fact }) }; };
// A card parked for the chef that asks nothing is no human's to act on: medium, no action, the kitchen's failure as its yellow fact.
export const NOT_ASKED_FACT = "No question asked";
const unaskedCard = (card: BoardCard, column: BoardColumn["key"]): BoardCard => { const fact = { text: NOT_ASKED_FACT, yellow: true as const }, away = awayCard(card, column); return { ...away, size: "medium", fact, facts: [fact, ...(away.facts ?? [])] }; };
export const withDesigns = (columns: readonly BoardColumn[], designs: ReadonlyMap<number, "review" | "sketches">, away: ReadonlySet<number>, unasked: ReadonlySet<number> = new Set()): BoardColumn[] =>
  inOrder(columns.map((column) => ({ ...column, cards: column.cards.map((card) => (unasked.has(card.ticket) ? unaskedCard(card, column.key) : away.has(card.ticket) ? awayCard(card, column.key) : { ...card, ...(card.action === undefined ? {} : { action: designs.get(card.ticket) === undefined ? card.action : designs.get(card.ticket) === "review" ? "Review" as const : "Choose a direction" as const }) })) })));
