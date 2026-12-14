// The closer's block in the Agents tab of « parade » (ticket 5672): the closer cannot run, and says why.
import type { Ecran } from "./commun.ts";
import { donnees, VERS_CLOSER, RAISON } from "./onglet-agents-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Agents de « parade », bloc du closer : the closer cannot run, and says why (#5672)",
  largeur: 1440,
  hauteur: 900,
  etapes: VERS_CLOSER,
  donnees: () => donnees(RAISON),
};
