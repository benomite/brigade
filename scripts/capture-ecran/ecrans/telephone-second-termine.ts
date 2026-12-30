import type { Ecran } from "./commun.ts";
import { DIMENSIONS, donnees, FRAME_DE_FIN, FRAME_DE_SORTIE, OUVRIR, REJOINT } from "./telephone-second-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Second du téléphone quand le second a fini : son code de sortie et le bouton qui le rouvre (#6672)",
  ...DIMENSIONS,
  etapes: OUVRIR,
  donnees: () => donnees(REJOINT, [FRAME_DE_SORTIE, FRAME_DE_FIN]),
};
