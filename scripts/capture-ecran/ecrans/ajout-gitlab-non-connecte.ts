// « Add a project » (#5759) : GitLab choisi, mais ce poste n'est connecté à aucun compte GitLab — « Sign in with GitLab », et rien n'est demandé à GitHub.
import type { Ecran } from "./commun.ts";
import { ajoutGitLab, CHOISIR_GITLAB } from "./ajout-gitlab-commun.ts";

export const ecran: Ecran = {
  dit: "« Add a project » : GitLab choisi, compte GitLab pas connecté — « Sign in with GitLab » (#5759)",
  largeur: 1440,
  hauteur: 900,
  etapes: CHOISIR_GITLAB,
  donnees: () => ajoutGitLab({ compteGitLab: { nonConnecte: true } }),
};
