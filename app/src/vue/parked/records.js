// @ts-check

/** @typedef {import("../../facts.ts").Card} Card */
/** @typedef {{ ticket: number, who: string, what: string | null, until: string | null, step: string | null, title?: string }} ParkedRecord */

export const CHEF = "the chef";

const INSTANT = /^(\d{4}-\d{2}-\d{2})T/;
/** @param {string | null | undefined} until */
const dayOf = (until) => (until === null || until === undefined ? null : (INSTANT.exec(until)?.[1] ?? until));

/**
 * @param {readonly Card[]} cards
 * @returns {ParkedRecord[]}
 */
export const chefRecords = (cards) =>
  cards.map(({ ticket, parque: parked, etape: step, titre: title }) => ({ ticket, who: CHEF, what: parked?.quoi ?? null, until: dayOf(parked?.jusqua), step: step ?? null, ...(title === undefined ? {} : { title: title }) }));

/**
 * @param {readonly ParkedRecord[]} records
 * @param {string} chef
 */
export const waitingFor = (records, chef) => records.filter(({ who }) => who === chef);
