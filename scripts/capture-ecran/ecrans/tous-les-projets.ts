// « Tous les projets » : l'écran sur lequel l'app s'ouvre — la barre, ce qui attend le chef sur chaque projet (son TODO, comme en
// tête du projet), puis une ligne par projet. Le process principal n'a pas encore dit ses lignes : elles disent la lecture (#6432).
import type { Facts } from "../../../app/src/facts.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";
import { QUESTION } from "./todo-card-commun.ts";

const parade = RENDUS.parade as Rendu;
const cantine = RENDUS.cantine as Rendu;
const MENU = { ticket: 5, titre: "La carte du midi", url: "https://github.com/chef/cantine/issues/5", chef: { sorte: "product-question", texte: "Does the lunch menu show the prices?\n- [resume] Show them\n- [resume] Hide them\n\nThe menu is printed too: prices change every week." } };

// Ce que la box rend des deux projets, chacun avec une question pour le chef.
export const AVEC_QUESTIONS: Record<string, Rendu> = {
  parade: { ...parade, facts: { ...parade.facts, attend: [QUESTION] } as Facts },
  cantine: { ...cantine, facts: { ...cantine.facts, compteurs: { ...cantine.facts.compteurs, attend: 1 }, attend: [MENU] } as Facts },
};

export const ecran: Ecran = {
  dit: "« Tous les projets », à l'ouverture de l'app : deux projets sur une box, l'un au travail, une question du chef sur chacun",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration(PROJETS)) }, envois: cuisine(AVEC_QUESTIONS) }),
};
