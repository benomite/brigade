// @ts-check
import { questionsOfCards } from "./questions-of-cards.js";

/**
 * @param {{ answers: Map<string, { question?: string | null }>, drafts: Map<string, string>, questions: Map<string, string | null | undefined> }} held
 * @param {{ nom: string }} project
 * @param {import("../../facts.ts").Column[]} columns
 */
export function forgetTheAnswersStale({ answers: answersAtCards, drafts: draftsOfCards, questions: questionsOfDrafts }, project, columns) {
  const scopes = questionsOfCards(project, columns);
  for (const key of answersAtCards.keys()) if (key.startsWith(`${project.nom}#`) && !scopes.has(key)) answersAtCards.delete(key);
  for (const [key, text] of draftsOfCards) {
    if (!key.startsWith(`${project.nom}#`) || scopes.has(key) || text.trim() !== "") continue;
    draftsOfCards.delete(key);
    questionsOfDrafts.delete(key);
  }
  for (const [key, { question }] of answersAtCards) if (key.startsWith(`${project.nom}#`) && scopes.get(key) !== question) answersAtCards.delete(key);
}
