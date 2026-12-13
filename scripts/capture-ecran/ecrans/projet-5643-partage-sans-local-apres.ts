// The same home once `withoutSharedBeforeFirst` has run (#5643): the shared project waits for a first local one, the sidebar holds no tile.
import { withoutSharedBeforeFirst } from "../../../app/src/shared-list/follow.ts";
import { cuisine, type Ecran, MAINTENANT } from "./commun.ts";
import { PARTAGES, PRETS, suivie } from "./projet-5643-partage-sans-local-avant.ts";

export const ecran: Ecran = {
  dit: "The desktop home, no project on this computer, one shared project: the sidebar holds no tile for it (#5643)",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: "#bienvenue button" }],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { prerequis: PRETS, demarrage: suivie(withoutSharedBeforeFirst({ partages: PARTAGES }, 0)) }, envois: cuisine({}) }),
};
