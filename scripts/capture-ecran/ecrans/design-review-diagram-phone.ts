import { donnees, seen } from "./design-review-commun.ts";
import { DIAGRAM } from "./design-review-diagram.ts";
import type { Ecran } from "./commun.ts";
import { HAUTEUR } from "./telephone-commun.ts";

export const ecran: Ecran = {
  dit: "La carte de revue sur le téléphone : elle s'ouvre sur le schéma avant/après et la question",
  largeur: 390,
  hauteur: HAUTEUR,
  etapes: [{ cliquer: "#tous .entree-du-todo button.recommande" }],
  donnees: donnees(seen(undefined, DIAGRAM), true),
};
