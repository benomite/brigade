// @ts-check
// A kitchen board card, as the sheet takes it: what the board knows of it is kept whole in `tableau`.
/** @param {import("../board/kitchen-board.ts").BoardCard} one @param {string} column @returns {import("../facts.ts").Card} */
export const cardOfBoard = (one, column) => ({ ticket: one.ticket, ouvrable: true, attendu: false, attend: [], dit: [], fiche: { titre: { valeur: one.title }, priorite: { sans: "not read" }, issue: true, ...(one.pr === null ? {} : { pr: true }) }, tableau: { carte: one, colonne: column.charAt(0).toUpperCase() + column.slice(1) } });
