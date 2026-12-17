// L'espace d'un projet dont les tickets et le code vivent sur GitLab (#5759) : « escale », son rail, ses cartes vers gitlab.com.
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS_SUR_GITLAB, RENDUS_GITLAB } from "./cuisine-gitlab.ts";

export const ecran: Ecran = {
  dit: "L'espace d'« escale », un projet sur GitLab : tickets et code sur gitlab.com, son rail en colonnes (#5759)",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: '#projets > button[title^="escale — "]' }],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: demarrage(configuration(PROJETS_SUR_GITLAB)), espace: [] },
    envois: cuisine(RENDUS_GITLAB),
  }),
};
