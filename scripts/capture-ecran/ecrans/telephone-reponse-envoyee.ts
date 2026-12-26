// Le téléphone connecté, une carte attend le chef : il l'ouvre, choisit sa réponse, et l'écran dit « Sent to the kitchen. »
// (cartes-du-chef/, vue « envoyee »).
import type { Facts } from "../../../app/src/facts.ts";
import { configuration, cuisine, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS } from "./cuisine-figee.ts";
import { demarrageDuTelephone, HAUTEUR } from "./telephone-commun.ts";

const PARADE = PROJETS[0]!;
const URL_DU_TICKET = "https://github.com/chef/parade/issues/12";

const FAITS: Facts = {
  etat: "ouverte",
  lu: "2026-10-13T10:04:11.000Z",
  compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 1, livres24h: 0 },
  kitchenBoard: { columns: [] },
  attend: [{ ticket: 12, titre: "Validation SIRET", url: URL_DU_TICKET, chef: { sorte: "blocked", texte: "Retry the release?\n- [resume] Retry it\n\nThe release run of parade 1.0.185 failed." } }],
};
const RENDU: Rendu = { facts: FAITS, status: ["project    parade", "kitchen    open", "", "rail       none", ""].join("\n"), station: "" };

export const ecran: Ecran = {
  dit: "Le téléphone connecté : une carte du chef ouverte, la réponse choisie, l'écran « Sent to the kitchen. »",
  largeur: 390,
  hauteur: HAUTEUR,
  etapes: [{ cliquer: '#tous .entree-du-todo button[title^="open #12"]' }, { cliquer: '#question-ouverte button.choix[data-bouton="recommande"]' }],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: {
      demarrage: { ...demarrageDuTelephone({ github: { compte: "benomite" } }), configuration: configuration([PARADE]) },
      repondreCarte: { repondue: true, dit: "your answer is posted on the issue" },
    },
    envois: cuisine({ parade: RENDU }),
  }),
};
