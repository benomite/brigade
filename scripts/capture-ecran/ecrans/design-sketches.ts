// The sketch screen on the desktop (spec 8.6): three sketches side by side, none selected, « Choose a sketch » off.
import { donnees, picture } from "./design-review-commun.ts";
import { OUVRIR } from "./design-review.ts";
import type { Ecran } from "./commun.ts";

export const sketches = {
  kind: "sketches",
  request: { kind: "sketches", head: "a".repeat(40), images: "c".repeat(64) },
  question: "How should the saved cards be laid out?",
  issueUrl: "https://github.com/chef/parade/issues/41",
  sketches: [
    { letter: "A", name: "A list", reason: "Simple, one card per row.", recommended: false, image: picture([90, 120, 200], 1) },
    { letter: "B", name: "A grid", reason: "Shows more cards at once.", recommended: true, image: picture([242, 153, 74], 3) },
    { letter: "C", name: "A carousel", reason: "Keeps the page short.", recommended: false, image: picture([100, 180, 120], 2) },
  ],
};

export const ecran: Ecran = {
  dit: "L'écran des esquisses sur le bureau : trois esquisses côte à côte, aucune choisie",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: donnees(sketches),
};
