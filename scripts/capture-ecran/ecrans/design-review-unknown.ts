// GitHub did not confirm the answer: « It may have been sent », and Check and try again (spec 8.5).
import { donnees, seen } from "./design-review-commun.ts";
import type { Ecran } from "./commun.ts";
import { OUVRIR } from "./design-review.ts";

export const ecran: Ecran = {
  dit: "La revue du design : la réponse n'est pas confirmée, « Check and try again »",
  largeur: 1440,
  hauteur: 900,
  etapes: [...OUVRIR, { saisir: ".revue-champ", texte: "Bigger button" }, { cliquer: ".revue-pied .revue-gestes button:first-child" }],
  donnees: donnees(seen(), false, { unknown: "GitHub did not answer" }),
};
