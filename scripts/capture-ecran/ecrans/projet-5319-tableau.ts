// Ticket #5319, « parade » : the board with its new card (three-line title, summary, tags), second folded so the six columns show
import type { Ecran } from "./commun.ts";
import { ecranDe } from "./projet-5275.ts";

export const ecran: Ecran = ecranDe({ dit: "The board of #5319: the card with its three-line title, its summary and its tags, second folded", replie: true });
