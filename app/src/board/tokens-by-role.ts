import type { BoardCard, BoardColumn, KitchenBoard } from "./kitchen-board.ts";
import type { BoardRead } from "./read.ts";
import { tokensTag } from "./card-facts.ts";

import { TOKEN_ROLES, type TokenRole } from "../../../runtime/src/shared/tokens-by-role.ts";

export { TOKEN_ROLES };
export type TokensByRole = Record<TokenRole, number>;
export type ReadTokensOfProject = () => Promise<string | undefined>;

export function parseRoles(roles: Record<string, unknown> | undefined): TokensByRole | undefined {
  const split = Object.fromEntries(TOKEN_ROLES.map((role) => [role, roles?.[role]])) as Record<string, unknown>;
  const counts = Object.values(split);
  return counts.every((tokens) => typeof tokens === "number" && tokens >= 0) && counts.some((tokens) => (tokens as number) > 0) ? (split as TokensByRole) : undefined;
}

export function parseTokensByTicket(output: string | undefined): ReadonlyMap<number, TokensByRole> {
  try {
    const byTicket = JSON.parse(output ?? "") as Record<string, { roles?: Record<string, unknown> }>;
    return new Map(Object.entries(byTicket).flatMap(([ticket, one]) => { const byRole = parseRoles(one?.roles); return byRole === undefined ? [] : [[Number(ticket), byRole] as const]; }));
  } catch {
    return new Map();
  }
}

export const totalOfRoles = (byRole: TokensByRole): number => TOKEN_ROLES.reduce((sum, role) => sum + byRole[role], 0);

function withSplit(card: BoardCard, byRole: TokensByRole | undefined): BoardCard {
  if (byRole === undefined) return card;
  const total = totalOfRoles(byRole);
  const before = card.tokens === undefined ? undefined : tokensTag(card.tokens);
  const facts = (card.facts ?? []).filter(({ text }) => text !== before);
  return { ...card, byRole, tokens: total, ...(card.facts === undefined ? {} : { facts: [...facts, { text: tokensTag(total) }] }) };
}

export async function withTokensByRole(readOne: BoardRead, read: ReadTokensOfProject): Promise<BoardRead> {
  const board = readOne.faits.kitchenBoard as KitchenBoard | undefined;
  if (board === undefined) return readOne;
  const byTicket = parseTokensByTicket(await read());
  const columns: BoardColumn[] = board.columns.map((column) => (column.key === "backlog" ? column : { ...column, cards: column.cards.map((card) => withSplit(card, byTicket.get(card.ticket))) }));
  return { ...readOne, faits: { ...readOne.faits, kitchenBoard: { ...board, columns } } };
}
