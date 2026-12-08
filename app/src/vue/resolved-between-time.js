// @ts-check
import { LIST_OF_CHEF } from "./todo/todo.js";

// Ce qu'une lecture dit d'une carte de TODO où le chef a tapé : rien, si elle est encore dans TODO avec la même question (n'importe
// laquelle, `question` indéfinie) ; sinon, en une ligne, ce qu'elle est devenue — son texte, lui, reste.
/** @param {import("../facts.ts").Rail} readOne @param {number} ticket @param {string | null | undefined} question @returns {string | undefined} */
export function resolvedBetweenTime(readOne, ticket, question) {
  const column = readOne.colonnes.find(({ cartes: cards, autres: others }) => [...cards, ...(others ?? [])].some((cardItem) => cardItem.ticket === ticket));
  const itsOwnOne = [...(column?.cartes ?? []), ...(column?.autres ?? [])].find((cardItem) => cardItem.ticket === ticket);
  if (column?.nom === LIST_OF_CHEF && itsOwnOne?.todo !== undefined) return question === undefined || itsOwnOne.todo.question === question ? undefined : `its question changed meanwhile — ${TEXT_GUARD}`;
  const become =
    column === undefined
      ? readOne.hors.some((cardItem) => cardItem.ticket === ticket)
        ? "is now outside the columns"
        : "has left the rail"
      : column.nom === LIST_OF_CHEF
        ? "no longer takes an answer on its card"
        : `is now in ${column.nom}`;
  return `resolved meanwhile: #${ticket} ${become} — ${TEXT_GUARD}`;
}
const TEXT_GUARD = "your text is kept here, nothing was sent";
