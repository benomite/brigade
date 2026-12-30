// The phone's Second tab connected to « box »: the second's terminal under the station it runs on.
import type { Ecran } from "./commun.ts";
import { DIMENSIONS, donnees, FRAME_DE_SORTIE, OUVRIR, REJOINT } from "./telephone-second-commun.ts";

export const ecran: Ecran = {
  dit: "L'onglet Second du téléphone, connecté à la box : le terminal du second et la station où il tourne (#6672)",
  ...DIMENSIONS,
  etapes: OUVRIR,
  donnees: () => donnees(REJOINT, [FRAME_DE_SORTIE]),
};
