// The Agents tab of « parade » (ticket 5624): every agent of the kitchen, what it is for, what it does now or since when it is
// idle, and its last actions; and, in `onglet-agents-vide`, nothing at work and nothing read.
import type { Ecran } from "./commun.ts";
import { donnees, OUVRIR } from "./onglet-agents-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Agents de « parade » : les cinq agents de la cuisine, leur rôle, ce qu'ils font, leurs dernières actions (#5624)",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: () => donnees(),
};
