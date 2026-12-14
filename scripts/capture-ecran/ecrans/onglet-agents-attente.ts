// The closer's block in the Agents tab of « parade » (ticket 5672): the closer waits for its next pass, no closing issue read.
import type { Ecran } from "./commun.ts";
import { donnees, VERS_CLOSER, ATTENTE } from "./onglet-agents-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Agents de « parade », bloc du closer : the closer waits for its next pass, no closing issue read (#5672)",
  largeur: 1440,
  hauteur: 900,
  etapes: VERS_CLOSER,
  donnees: () => donnees(ATTENTE),
};
