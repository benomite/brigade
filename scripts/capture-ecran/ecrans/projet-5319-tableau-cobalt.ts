// Ticket #5319, « parade » : the same board in the project color cobalt
import type { Ecran } from "./commun.ts";
import { ecranDe } from "./projet-5275.ts";

export const ecran: Ecran = ecranDe({ dit: "The board of #5319 in the project color cobalt (#4579eb), second folded", couleur: "#4579eb", replie: true });
