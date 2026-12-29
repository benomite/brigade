// @ts-check

/** @typedef {import("../../facts.ts").Card} Card */
/** @typedef {import("../../facts.ts").Column} Column */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

export const LIST_OF_CHEF = "Awaiting you";
const ON_THE_RAIL = "On the rail";

/** @param {Card} card */
export const isRed = (card) => card.parque?.chef === true;

/**
 * @param {Card} card
 * @param {readonly string[]} names
 */
export const columnOf = (card, names) => (card.etape !== undefined && names.includes(card.etape) ? card.etape : ON_THE_RAIL);

/**
 * @param {readonly Column[]} readEntries
 * @returns {{ colonnes: Column[], compte: string, autres: Card[] | undefined }}
 */
export function tidyTheRail(readEntries) {
  const list = readEntries.find(({ nom: name }) => name === LIST_OF_CHEF);
  const ofChef = list?.cartes ?? [];
  const theSteps = readEntries.filter(({ nom: name }) => name !== LIST_OF_CHEF);
  const withoutRail = ofChef.length > 0 && !theSteps.some(({ nom: name }) => name === ON_THE_RAIL);
  const steps = withoutRail ? [{ nom: ON_THE_RAIL, ton: "gris", compte: "0", cartes: [], vide: "" }, ...theSteps] : theSteps;
  const names = steps.map(({ nom: name }) => name);
  let red = ofChef.filter(isRed).length;
  const columns = steps.map((column) => {
    const come = ofChef.filter((card) => columnOf(card, names) === column.nom);
    const itsOwn = column.cartes.filter(isRed);
    red += itsOwn.length;
    const inHead = [...come, ...itsOwn];
    const cards = [...inHead, ...column.cartes.filter((card) => !isRed(card))];
    return { ...column, compte: column.compte === "?" ? "?" : String(cards.length), cartes: cards };
  });
  return { colonnes: columns, compte: list?.compte === "?" ? "?" : String(red), autres: list?.autres };
}
