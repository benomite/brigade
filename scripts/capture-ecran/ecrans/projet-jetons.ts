// The tokens band of « parade » (ticket 6595): the day and the week by role, with the work they bought.
import type { Ecran } from "./commun.ts";
import { donnees, OUVRIR } from "./projet-jetons-commun.ts";

export const ecran: Ecran = {
  dit: "La bande des jetons de « parade » : le jour et la semaine par rôle, avec le travail qu'ils ont acheté (#6595)",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: () => donnees(),
};
