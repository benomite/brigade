// The phone's Second tab while it connects: « Connecting to box… ».
import type { Ecran } from "./commun.ts";
import { DIMENSIONS, donnees, OUVRIR } from "./telephone-second-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Second du téléphone pendant la connexion : « Connecting to box… » (#6672)",
  ...DIMENSIONS,
  etapes: OUVRIR,
  donnees: () => donnees({ __enAttente: true }),
};
