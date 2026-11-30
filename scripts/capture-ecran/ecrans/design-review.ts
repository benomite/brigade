// The design review of PR #7 on the desktop (spec 8.5): parade's TODO card says « Approve screens », and the view opens side by side on the first screen.
import { donnees, seen } from "./design-review-commun.ts";
import type { Ecran } from "./commun.ts";

export const OUVRIR = [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: ".avis-du-todo > button" }, { cliquer: ".avis-du-todo button.recommande" }];

export const ecran: Ecran = {
  dit: "La revue du design sur le bureau : « Approve screens » ouvert, avant et après côte à côte",
  largeur: 1440,
  hauteur: 900,
  etapes: OUVRIR,
  donnees: donnees(seen()),
};
