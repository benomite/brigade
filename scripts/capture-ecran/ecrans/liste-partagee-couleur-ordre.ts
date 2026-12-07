// La barre après un changement de couleur et d'ordre venu de `look-<id>.json` (#5367) : calculus-workspace passe en tête, en
// corail, mirrorlab prend le vert.
import type { Project } from "../../../app/src/config.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS_DU_CHEF, RENDUS_DU_CHEF } from "./barre-des-projets.ts";

const AVEC = (nom: string, couleur: string): Project => {
  const projet = PROJETS_DU_CHEF.find((p) => p.nom === nom)!;
  return { ...projet, couleurs: { onglet: couleur, accent: couleur } };
};
const PROJETS: Project[] = [AVEC("calculus-workspace", "#f2994a"), PROJETS_DU_CHEF[0]!, AVEC("mirrorlab", "#5fc38a"), PROJETS_DU_CHEF[1]!, PROJETS_DU_CHEF[3]!];

export const ecran: Ecran = {
  dit: "La barre après un changement de couleur et d'ordre lu du gist partagé : calculus-workspace en tête, mirrorlab en vert",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration(PROJETS)) }, envois: cuisine(RENDUS_DU_CHEF) }),
};
