// L'écran de migration (#5364, direction B de #5361) : la liste préparée, les projets prêts d'abord, puis, en jaune, un dépôt que
// cet ordinateur ne lit pas — gardé, avec son 404.
import type { Plan } from "../../../app/src/shared-list/migration.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS_DU_CHEF, RENDUS_DU_CHEF } from "./barre-des-projets.ts";

const PLAN: Plan = {
  ready: [
    { id: "1001", repository: "acme/widgets", sources: ["computer", "station"] },
    { id: "1003", repository: "acme/gadgets", sources: ["station", "phone"] },
    { id: "1004", repository: "acme/sprockets", sources: ["phone"] },
  ],
  unreadable: [{ repository: "acme/hidden", reason: "GitHub answers 404: this account cannot read this repository", sources: ["phone"] }],
  notes: [],
};

export const ecran: Ecran = {
  dit: "L'écran de migration : les projets prêts, puis en jaune un dépôt illisible (404), gardé — confirmer ne déplace aucun projet",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration(PROJETS_DU_CHEF)), migration: PLAN }, envois: cuisine(RENDUS_DU_CHEF) }),
};
