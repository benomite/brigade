// L'espace de « parade », la vue du rail seule (#1695), et la fiche de #12 ouverte : elle offre ses gestes.
import { ecranDeLaFicheDeParade } from "./espace-projet-feuille.ts";

// La case de parade, puis la carte de #12 (colonne TODO).
export const ecran = ecranDeLaFicheDeParade("L'espace de « parade », la vue du rail seule (#1695) : la fiche de #12 offre ses gestes", '#rail li.board-card[data-ticket="12"] .board-card-title');
