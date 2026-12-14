// The closer's block in the Agents tab of « parade » (ticket 5672): the closer's block on a phone.
import type { Ecran } from "./commun.ts";
import { donnees, VERS_CLOSER, SUR_LA_BOX } from "./onglet-agents-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Agents de « parade », bloc du closer : the closer's block on a phone, whose project cooks on the box (#5705)",
  largeur: 390,
  hauteur: 915,
  etapes: VERS_CLOSER,
  donnees: () => donnees(SUR_LA_BOX),
};
