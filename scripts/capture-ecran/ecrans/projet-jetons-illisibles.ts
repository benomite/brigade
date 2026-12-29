import type { Ecran } from "./commun.ts";
import { donnees, OUVRIR } from "./projet-jetons-commun.ts";

export const ecran: Ecran = {
  dit: "La bande des jetons quand la commande échoue : elle le dit et ne montre aucun nombre (#6595)",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: () => donnees({ sans: "the tokens command failed (exit 2): no such project" }),
};
