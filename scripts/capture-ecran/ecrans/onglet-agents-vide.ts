// The Agents tab of « parade » with nothing at work and nothing read (ticket 5624): the five agents still shown, each idle.
import type { Ecran } from "./commun.ts";
import { donnees, OUVRIR, RIEN } from "./onglet-agents-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Agents de « parade » sans agent au travail ni action lue : les cinq agents restent, chacun au repos (#5624)",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: () => donnees(RIEN),
};
