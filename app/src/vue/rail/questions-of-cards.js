// @ts-check
/**
 * @param {{ nom: string }} project
 * @param {import("../../facts.ts").Column[]} columns
 * @returns {Map<string, string | null>}
 */
export const questionsOfCards = (project, columns) => new Map(columns.flatMap(({ cartes: cards, autres: others }) => [...cards, ...(others ?? [])]).flatMap(({ ticket, todo }) => (todo === undefined ? [] : [[`${project.nom}#${ticket}`, todo.question]])));
