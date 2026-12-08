// @ts-check
import { cardsScopes } from "../cards-scopes.js";

// Une carte de TODO à laquelle le chef vient de répondre reste dans sa colonne, disant sa réponse envoyée (card-todo.js). Une réponse
// que les faits lus ne portent plus — la carte a quitté TODO, ou pose une autre question — est oubliée, et son brouillon avec.
/**
 * @param {{ answers: Map<string, { question?: string | null }>, drafts: Map<string, string>, questions: Map<string, string | null | undefined> }} held
 * @param {{ nom: string }} project @param {import("../../facts.ts").Column[]} columns
 */
export function forgetTheAnswersStale({ answers: answersAtCards, drafts: draftsOfCards, questions: questionsOfDrafts }, project, columns) {
  const scopes = cardsScopes(project, columns);
  for (const key of answersAtCards.keys()) if (key.startsWith(`${project.nom}#`) && !scopes.has(key)) answersAtCards.delete(key);
  // Un brouillon vide part avec sa carte ; un autre reste, sur une carte résolue (ticket 2151).
  for (const [key, text] of draftsOfCards) {
    if (!key.startsWith(`${project.nom}#`) || scopes.has(key) || text.trim() !== "") continue;
    draftsOfCards.delete(key);
    questionsOfDrafts.delete(key);
  }
  for (const [key, { question }] of answersAtCards) if (key.startsWith(`${project.nom}#`) && scopes.get(key) !== question) answersAtCards.delete(key);
}
