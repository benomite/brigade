// The design review on the phone (spec 8.5): one image at a time, Before and After, targets of 44px.
import { donnees, seen } from "./design-review-commun.ts";
import type { Ecran } from "./commun.ts";
import { HAUTEUR } from "./telephone-commun.ts";

export const ecran: Ecran = {
  dit: "La revue du design sur le téléphone : une image à la fois, Before et After",
  largeur: 390,
  hauteur: HAUTEUR,
  etapes: [{ cliquer: "#cartes-du-chef .carte-a-ouvrir" }, { cliquer: "#cartes-du-chef button.recommande" }],
  donnees: donnees(seen(), true),
};
