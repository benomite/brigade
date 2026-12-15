// « Tous les projets » avec un projet sur GitLab (#5759) : « parade » sur GitHub et « escale » sur gitlab.com, côte à côte — les pastilles de chaque carte disent où vivent ses tickets et son code.
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";
import { PROJETS_SUR_GITLAB, RENDUS_GITLAB } from "./cuisine-gitlab.ts";

export const ecran: Ecran = {
  dit: "« Tous les projets », avec « escale » sur GitLab à côté de « parade » sur GitHub : les pastilles de chaque projet (#5759)",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration([PROJETS[0]!, ...PROJETS_SUR_GITLAB])) }, envois: cuisine({ parade: RENDUS.parade!, ...RENDUS_GITLAB }) }),
};
