// The phone's Second tab when no address of the station answers: which station, what was tried.
import type { Ecran } from "./commun.ts";
import { DIMENSIONS, donnees, OUVRIR } from "./telephone-second-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Second du téléphone quand aucune adresse ne répond : la station et ce qui a été essayé (#6672)",
  ...DIMENSIONS,
  etapes: OUVRIR,
  donnees: () => donnees({ echec: "unreachable" }),
};
