// La liste partagée quand GitHub est injoignable (#5365) : la dernière liste lue, et le signe jaune « not up to date » avec l'heure de cette lecture.
import type { Followed } from "../../../app/src/shared-list/follow.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS_DU_CHEF, RENDUS_DU_CHEF } from "./barre-des-projets.ts";
import { PARTAGES } from "./liste-partagee-barre.ts";

const suivie = (suivi: Followed) => {
  const debut = demarrage(configuration(PROJETS_DU_CHEF));
  return { ...debut, configuration: { ...debut.configuration, ...suivi } };
};

export const ecran: Ecran = {
  dit: "La barre avec la dernière liste lue et le signe jaune « not up to date », GitHub étant injoignable",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: suivie({ partages: PARTAGES, listePasAJour: { lueLe: Date.parse(MAINTENANT) - 3 * 60_000 } }) }, envois: cuisine(RENDUS_DU_CHEF) }),
};
