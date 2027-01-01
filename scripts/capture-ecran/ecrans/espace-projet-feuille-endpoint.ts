import { DETAILS_LUS, ecranDeLaFicheDeParade } from "./espace-projet-feuille.ts";

export const ecran = ecranDeLaFicheDeParade("L'espace de « parade » (#6734) : la feuille de #12, livrée sur un point d'accès de modèle — une ligne dit le moteur et son modèle", '[data-ticket="12"] .board-card-title', { lireDetailsDeFiche: { ...DETAILS_LUS, engine: "endpoint", model: "open-model" } });
