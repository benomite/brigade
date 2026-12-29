import type { BoardCard, BoardColumn, KitchenBoard } from "./kitchen-board.ts";
import type { BoardRead } from "./read.ts";
import { tokensTag } from "./card-facts.ts";

import { TOKEN_ROLES, type TokenRole } from "../../../runtime/src/shared/tokens-by-role.ts";

export { TOKEN_ROLES };
export type TokensByRole = Record<TokenRole, number>;
export type ReadTokensOfTicket = (ticket: number) => Promise<string | undefined>;

export function parseTokensByRole(output: string | undefined): TokensByRole | undefined {
  try {
    const roles = (JSON.parse(output ?? "") as { roles?: Record<string, unknown> }).roles;
    const split = Object.fromEntries(TOKEN_ROLES.map((role) => [role, roles?.[role]])) as Record<string, unknown>;
    const counts = Object.values(split);
    return counts.every((tokens) => typeof tokens === "number" && tokens >= 0) && counts.some((tokens) => (tokens as number) > 0) ? (split as TokensByRole) : undefined;
  } catch {
    return undefined;
  }
}

export const totalOfRoles = (byRole: TokensByRole): number => TOKEN_ROLES.reduce((sum, role) => sum + byRole[role], 0);

async function splitOf(card: BoardCard, read: ReadTokensOfTicket): Promise<BoardCard> {
  const byRole = parseTokensByRole(await read(card.ticket));
  if (byRole === undefined) return card;
  const total = totalOfRoles(byRole);
  const before = card.tokens === undefined ? undefined : tokensTag(card.tokens);
  const facts = (card.facts ?? []).filter(({ text }) => text !== before);
  return { ...card, byRole, tokens: total, ...(card.facts === undefined ? {} : { facts: [...facts, { text: tokensTag(total) }] }) };
}

export async function withTokensByRole(readOne: BoardRead, read: ReadTokensOfTicket): Promise<BoardRead> {
  const board = readOne.faits.kitchenBoard as KitchenBoard | undefined;
  if (board === undefined) return readOne;
  const columns: BoardColumn[] = await Promise.all(board.columns.map(async (column) => ({ ...column, cards: await Promise.all(column.cards.map((card) => splitOf(card, read))) })));
  return { ...readOne, faits: { ...readOne.faits, kitchenBoard: { ...board, columns } } };
}
