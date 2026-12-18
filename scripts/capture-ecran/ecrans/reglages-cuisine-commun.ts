// Les réglages de cuisine de « parade » sous Settings (#5681), lus tels que shownKitchenSettings les rend : les trois écrans
// (défauts, `design: chef`, un changement proposé) ne diffèrent que par le fichier lu et les étapes.
import { type CloserOfProject } from "../../../runtime/src/shared/closer-settings.ts";
import { shownKitchenSettings } from "../../../runtime/src/shared/kitchen-settings-of-project.ts";
import { readSettings } from "../../../runtime/src/shared/design/review-file.ts";
import { readTools } from "../../../runtime/src/shared/tools-declaration.ts";
import { configuration, cuisine, demarrage, type Ecran, type Etape, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

export const OUVRIR: Etape[] = [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: "#onglets-du-projet button:nth-child(5)" }];

export function reglagesDeCuisine(dit: string, fichier: string | null, etapes: Etape[] = [], reponses: Record<string, unknown> = {}, closer: CloserOfProject = { calibration: null, maxRemovedLines: null }, outils: string | null = null): Ecran {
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
        reglagesDeLaCuisine: shownKitchenSettings({ settings: readSettings(fichier), tools: outils === null ? { tools: [], legacyHosts: [], problems: [] } : { tools: readTools(outils).tools, legacyHosts: [], problems: readTools(outils).problemes }, closer, branche: "main" }),
        ...reponses,
      },
      envois: cuisine(RENDUS),
    }),
  };
}
