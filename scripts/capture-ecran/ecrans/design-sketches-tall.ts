// The sketch screen on a tall window (2560×1440): the footer sits below the sketches.
import { sketches } from "./design-sketches.ts";
import { donnees } from "./design-review-commun.ts";
import { OUVRIR } from "./design-review.ts";
import type { Ecran } from "./commun.ts";

export const ecran: Ecran = {
  dit: "L'écran des esquisses sur une grande fenêtre : le pied sous les esquisses",
  largeur: 2560,
  hauteur: 1440,
  etapes: OUVRIR,
  donnees: donnees(sketches),
};
