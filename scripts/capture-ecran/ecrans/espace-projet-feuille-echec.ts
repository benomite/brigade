// L'espace de « parade », la feuille de #12 ouverte (#5284) : sa lecture des détails sur GitHub, en échec.
import { ecranDeLaFicheDeParade } from "./espace-projet-feuille.ts";

export const ecran = ecranDeLaFicheDeParade("L'espace de « parade » (#5284) : la feuille de #12, ses détails illisibles : la phrase et « Try again »", '#rail li.board-card[data-ticket="12"] .board-card-title', { lireDetailsDeFiche: { __rejet: "GitHub answered HTTP 502" } });
