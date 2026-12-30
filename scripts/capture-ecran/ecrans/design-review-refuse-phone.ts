// Refuse on the phone (#6653): the reason fills the screen, then Rework it or Drop it.
import { donnees, seen } from "./design-review-commun.ts";
import type { Ecran } from "./commun.ts";
import { REFUSER } from "./design-review-refuse.ts";
import { HAUTEUR } from "./telephone-commun.ts";

export const ecran: Ecran = {
  dit: "La revue sur le téléphone : « Refuse » ouvert, une raison, « Rework it » ou « Drop it »",
  largeur: 390,
  hauteur: HAUTEUR,
  etapes: [{ cliquer: "#tous .entree-du-todo button.recommande" }, ...REFUSER],
  donnees: donnees(seen(), true),
};
