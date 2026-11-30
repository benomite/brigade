// The sketch screen on the phone (spec 8.6): one sketch at a time, previous and next, targets of 44px.
import { donnees } from "./design-review-commun.ts";
import { sketches } from "./design-sketches.ts";
import type { Ecran } from "./commun.ts";
import { HAUTEUR } from "./telephone-commun.ts";

export const ecran: Ecran = {
  dit: "L'écran des esquisses sur le téléphone : une esquisse à la fois, B choisie",
  largeur: 390,
  hauteur: HAUTEUR,
  etapes: [{ cliquer: "#cartes-du-chef .carte-a-ouvrir" }, { cliquer: "#cartes-du-chef button.recommande" }, { cliquer: '.revue-pages button:last-child' }],
  donnees: donnees(sketches, true),
};
