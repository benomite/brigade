// A new screen has no « before »: the view shows its only image and says why (spec 8.5).
import { donnees, seen } from "./design-review-commun.ts";
import type { Ecran } from "./commun.ts";
import { OUVRIR } from "./design-review.ts";

export const ecran: Ecran = {
  dit: "La revue du design : un écran nouveau, sa seule image et pourquoi",
  largeur: 1440,
  hauteur: 900,
  etapes: [...OUVRIR, { cliquer: ".revue-ecran:nth-child(2)" }],
  donnees: donnees(seen()),
};
