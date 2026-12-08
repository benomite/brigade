// L'espace de « parade » sur un téléphone (la page étroite) : la colonne Cooking choisie, sa carte et le plan de son cook (#4052).
import { type Ecran } from "./commun.ts";
import { ecran as large } from "./espace-projet-cuisine-neuve.ts";

export const ecran: Ecran = {
  dit: "L'espace de « parade » sur un téléphone, la colonne Cooking : sa carte montre le plan de son cook (#4052)",
  largeur: 412,
  hauteur: 915,
  etapes: [...large.etapes ?? [], { cliquer: '.tuile-de-colonne[data-colonne="Cooking"]' }],
  donnees: large.donnees,
};
