// Les réglages de cuisine de « parade » sous Settings (#5681), lus tels que shownKitchenSettings les rend : les trois écrans
// (défauts, `design: chef`, un changement proposé) ne diffèrent que par le fichier lu et les étapes.
import { shownKitchenSettings } from "../../../runtime/src/shared/kitchen-settings-of-project.ts";
import { readSettings } from "../../../runtime/src/shared/design/review-file.ts";
import { configuration, cuisine, demarrage, type Ecran, type Etape, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

export const OUVRIR: Etape[] = [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: "#onglets-du-projet button:nth-child(5)" }];

export function reglagesDeCuisine(dit: string, fichier: string | null, etapes: Etape[] = [], reponses: Record<string, unknown> = {}): Ecran {
  return {
    dit,
    largeur: 1440,
    hauteur: 1500,
    etapes: [...OUVRIR, ...etapes],
    donnees: () => ({
      maintenant: MAINTENANT,
      reponses: {
        demarrage: demarrage(configuration([PROJETS[0]!, PROJETS[1]!])),
        espace: [],
        reglagesDeLaCuisine: shownKitchenSettings({ settings: readSettings(fichier), network: { hosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: "main" }),
        ...reponses,
      },
      envois: cuisine(RENDUS),
    }),
  };
}
