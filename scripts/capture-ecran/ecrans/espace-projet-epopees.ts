// L'espace d'un projet : le rail au centre, son second à droite — « parade », ouvert par sa case
// dans la barre.
import { type Ecran } from "./commun.ts";
import { RENDUS } from "./cuisine-epopees.ts";
import { avecLeSecond, ecran as espace } from "./espace-projet.ts";

export const ecran: Ecran = {
  ...espace,
  dit: "L'espace de « parade » avec deux épopées ouvertes : une ligne chacune au-dessus des colonnes (#4827)",
  donnees: avecLeSecond(RENDUS),
};
