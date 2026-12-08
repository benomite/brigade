// @ts-check
// Les cartes de TODO que des colonnes portent, par projet et ticket, et la question de chacune.
/** @param {{ nom: string }} project @param {import("../facts.ts").Column[]} columns @returns {Map<string, string | null>} */
export const cardsScopes = (project, columns) => new Map(columns.flatMap(({ cartes: cards, autres: others }) => [...cards, ...(others ?? [])]).flatMap(({ ticket, todo }) => (todo === undefined ? [] : [[`${project.nom}#${ticket}`, todo.question]])));
