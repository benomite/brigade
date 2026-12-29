import { holdRemovals, type WhereServed } from "../../../app/src/removal.ts";
import { configuration, cuisine, demarrage, type Ecran, type Etape, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const PARADE = PROJETS[0]!;
const FICHIER = "/Users/chef/.config/brigade/app.json";
const removals = holdRemovals({ chemin: FICHIER, retirer: () => undefined });

export const SERVI_ICI: WhereServed = {
  here: { projectsFile: "/Users/chef/.config/brigade/station/kitchen/projects", kitchenName: "parade", clone: "/Users/chef/.config/brigade/station/clones/parade", state: "/Users/chef/.config/brigade/station/kitchen/parade" },
  elsewhere: [],
  stationsRead: true,
};
export const SERVI_PAR_LA_BOX: WhereServed = { elsewhere: [{ nom: "box", machine: "Debian 12 · 8 cores" }], stationsRead: true };

const OUVRIR_LE_RETRAIT: Etape[] = [
  { cliquer: '#projets > button[title^="parade — "]' },
  { cliquer: "#onglets-du-projet button:nth-child(5)" },
  { cliquer: '#retrait button[title^="“Remove from the app”"]' },
];

export function ecranDuRetrait(dit: string, ou: WhereServed, clic?: string): Ecran {
  return {
    dit,
    largeur: 1440,
    hauteur: 900,
    etapes: clic === undefined ? OUVRIR_LE_RETRAIT : [...OUVRIR_LE_RETRAIT, { cliquer: clic }],
    donnees: () => ({
      maintenant: MAINTENANT,
      reponses: {
        demarrage: demarrage(configuration([PARADE, PROJETS[1]!])),
        espace: [],
        retrait: removals.etat(PARADE, ou),
        retirerDeLApp: removals.retirerDeLApp(PARADE, ou, () => ({ depots: [] })),
      },
      envois: cuisine(RENDUS),
    }),
  };
}
