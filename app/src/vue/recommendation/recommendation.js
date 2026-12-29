// @ts-check

/**
 * @param {{ question: string | null, choix: { texte: string }[], recommandation?: { rang: number, pourquoi: string } | null }} carte
 * @returns {{ rang: number, texte: string, pourquoi: string | null } | null}
 */
export function recommendationOf({ question, choix: choice, recommandation: recommendation }) {
  if (question === null || recommendation === null) return null;
  const rank = recommendation === undefined ? 1 : recommendation.rang;
  const taken = choice[rank - 1];
  return taken === undefined ? null : { rang: rank, texte: taken.texte, pourquoi: recommendation?.pourquoi ?? null };
}
