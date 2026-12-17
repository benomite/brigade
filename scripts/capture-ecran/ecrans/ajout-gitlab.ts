// « Add a project » (#5759) : GitLab choisi, le compte GitLab de ce poste connecté — ses projets sur gitlab.com, à choisir d'un clic.
import type { Ecran } from "./commun.ts";
import { ajoutGitLab, CHOISIR_GITLAB, PROJETS_GITLAB } from "./ajout-gitlab-commun.ts";

export const ecran: Ecran = {
  dit: "« Add a project » : GitLab choisi, compte GitLab connecté — ses projets listés (#5759)",
  largeur: 1440,
  hauteur: 900,
  etapes: CHOISIR_GITLAB,
  donnees: () => ajoutGitLab({ compteGitLab: { login: "chef" }, depotsGitLab: { depots: PROJETS_GITLAB } }),
};
