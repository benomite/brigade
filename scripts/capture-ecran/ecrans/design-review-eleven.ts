// The design review with 11 screens (epic #5275's PR): the footer sits below the list and the image, at 1440×900 and on a tall window.
import { donnees, picture, seen } from "./design-review-commun.ts";
import { OUVRIR } from "./design-review.ts";
import type { Ecran } from "./commun.ts";

// Real captures are big and tall: that is what used to push the footer out of place.
const BEFORE = picture([90, 120, 200], 2, [1200, 2400]);
const AFTER = picture([242, 153, 74], 3, [1200, 2400]);
const eleven = Array.from({ length: 11 }, (_, i) => ({ name: `Screen ${i + 1} of the saved cards`, note: "A card now shows its last four digits.", before: BEFORE, after: AFTER }));
const scene = (largeur: number, hauteur: number): Ecran => ({
  dit: `La revue du design avec 11 écrans à ${largeur}×${hauteur} : le pied sous la liste et l'image`,
  largeur,
  hauteur,
  etapes: OUVRIR,
  donnees: donnees(seen(eleven)),
});
export const ecran: Ecran = scene(1440, 900);
export const grand = scene(2560, 1440);
