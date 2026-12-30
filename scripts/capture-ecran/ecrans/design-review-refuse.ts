// Refuse, beside Approve and merge (#6653): one reason in the chef's words, then Rework it or Drop it.
import { donnees, seen } from "./design-review-commun.ts";
import type { Ecran } from "./commun.ts";
import { OUVRIR } from "./design-review.ts";

export const REFUSER = [{ cliquer: ".revue-pied > .revue-gestes > button:first-child" }, { saisir: ".revue-champ", texte: "We keep the old card: this one adds a step." }];

export const ecran: Ecran = {
  dit: "La revue sur le bureau : « Refuse » ouvert, une raison dans les mots du chef, « Rework it » ou « Drop it »",
  largeur: 1440,
  hauteur: 900,
  etapes: [...OUVRIR, ...REFUSER],
  donnees: donnees(seen()),
};
