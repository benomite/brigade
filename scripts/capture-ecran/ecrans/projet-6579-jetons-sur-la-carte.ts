import type { Ecran } from "./commun.ts";
import { ecranDe } from "./projet-5275.ts";

const COMMUN = ecranDe({ dit: "", jetons: true });

export const ecran: Ecran = {
  ...COMMUN,
  dit: "The board of #6579: the cards of the Pass and Served columns carry their tokens by role as a bar",
  etapes: [...COMMUN.etapes, { defiler: '[data-ticket="9"]' }],
};
