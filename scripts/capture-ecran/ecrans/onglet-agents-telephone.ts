// The Agents tab of « parade » on a phone (ticket 5327): every agent of the kitchen, what it is for, what it does now or since
// when it is idle, and its last actions (#5624).
import type { Ecran } from "./commun.ts";
import { donnees, OUVRIR } from "./onglet-agents-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Agents de « parade » sur le téléphone (#5327) : les cinq agents de la cuisine, leur rôle, ce qu'ils font, leurs dernières actions (#5624)",
  largeur: 390,
  hauteur: 915,
  etapes: OUVRIR,
  donnees: () => donnees(),
};
