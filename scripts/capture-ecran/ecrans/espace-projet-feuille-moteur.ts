// L'espace de « parade », la feuille de #12 ouverte (#5861) : sa lecture des détails sur GitHub, lue, livrée par Codex.
import { DETAILS_LUS, ecranDeLaFicheDeParade } from "./espace-projet-feuille.ts";

export const ecran = ecranDeLaFicheDeParade("L'espace de « parade » (#5861) : la feuille de #12, livrée par Codex — une ligne dit le moteur", '[data-ticket="12"] .board-card-title', { lireDetailsDeFiche: { ...DETAILS_LUS, engine: "codex" } });
