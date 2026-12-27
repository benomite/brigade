// The card « to look at » on a phone, unfolded: one image at a time, Before or After, as in the design review on a phone.
import type { Ecran } from "./commun.ts";
import { ecran as open } from "./to-look-at-open.ts";

export const ecran: Ecran = {
  ...open,
  dit: "The card to look at on a phone, unfolded: the merged screen one image at a time, Before or After",
  largeur: 390,
  hauteur: 844,
};
