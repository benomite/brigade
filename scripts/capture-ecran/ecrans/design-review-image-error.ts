// An image that did not load: its line says so with a Try again, and Approve and merge stays off (spec 8.5).
import { donnees, picture, seen } from "./design-review-commun.ts";
import type { Ecran } from "./commun.ts";
import { OUVRIR } from "./design-review.ts";

export const ecran: Ecran = {
  dit: "La revue du design : une image en échec, « Approve and merge » éteint, « Send back » possible",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: donnees(seen([{ name: "Saved cards", note: "A card now shows its last four digits.", before: { error: "GitHub answered HTTP 502 on the image" }, after: picture([242, 153, 74], 3) }])),
};
