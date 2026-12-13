// The closer's block in the Agents tab of « parade » (ticket 5672): no station serves the project.
import type { Ecran } from "./commun.ts";
import { donnees, VERS_CLOSER, SANS_STATION } from "./onglet-agents-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Agents de « parade », bloc du closer : no station serves the project (#5672)",
  largeur: 1440,
  hauteur: 900,
  etapes: VERS_CLOSER,
  donnees: () => donnees(SANS_STATION),
};
