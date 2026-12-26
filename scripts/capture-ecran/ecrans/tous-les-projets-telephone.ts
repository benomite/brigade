// « Tous les projets » sur le téléphone connecté (#6432) : la même tête, ce qui attend le chef sur chaque projet avec ses gestes, puis les
// projets, en une colonne.
import { configuration, cuisine, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS } from "./cuisine-figee.ts";
import { demarrageDuTelephone, HAUTEUR, LARGEUR } from "./telephone-commun.ts";
import { AVEC_QUESTIONS } from "./tous-les-projets.ts";

export const ecran: Ecran = {
  dit: "« Tous les projets » sur le téléphone : une question du chef sur chaque projet, avec ses boutons, au-dessus des projets",
  largeur: LARGEUR,
  hauteur: HAUTEUR,
  etapes: [],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: { ...demarrageDuTelephone({ github: { compte: "benomite" } }), configuration: configuration(PROJETS) } },
    envois: cuisine(AVEC_QUESTIONS),
  }),
};
