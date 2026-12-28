// @ts-check

/**
 * @param {{ rail: { colonnes: { cartes: any[], autres?: any[] }[], hors: any[] } } | undefined} board
 * @param {number} ticket
 */
export function cardOnTheRail(board, ticket) {
  if (board === undefined) return undefined;
  const { colonnes: columns, hors: outside } = board.rail;
  return [...columns.flatMap(({ cartes: cards, autres: others }) => [...cards, ...(others ?? [])]), ...outside].find((cardItem) => cardItem.ticket === ticket);
}
