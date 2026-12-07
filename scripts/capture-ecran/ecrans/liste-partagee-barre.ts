// La liste partagée dans la barre (#5365, direction B de #5361) : un projet du gist sans dossier sur cet ordinateur (une case discrète,
// « no folder on this computer » au survol) et un dépôt que ce poste ne peut pas lire (jaune, 404, son identifiant et non un nom).
import type { Followed } from "../../../app/src/shared-list/follow.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS_DU_CHEF, RENDUS_DU_CHEF } from "./barre-des-projets.ts";

export const PARTAGES: Followed["partages"] = [
  { id: "1001", nom: "acme/widgets", sigle: "WID" },
  { id: "1002", nom: "Repository 1002", illisible: "GitHub answers 404: this account cannot read this repository", sigle: "?" },
];

const suivie = (suivi: Followed) => {
  const debut = demarrage(configuration(PROJETS_DU_CHEF));
  return { ...debut, configuration: { ...debut.configuration, ...suivi } };
};

export const ecran: Ecran = {
  dit: "La barre avec deux projets du gist partagé : WID sans dossier sur cet ordinateur (discret), et un dépôt illisible (404, jaune)",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: suivie({ partages: PARTAGES }) }, envois: cuisine(RENDUS_DU_CHEF) }),
};
