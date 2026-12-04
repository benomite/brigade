// L'espace de « parade », la feuille de #12 ouverte (#5284) : sa lecture des détails sur GitHub, en échec.
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "fil repris : la session d'hier", arrete: false };
const PARADE = RENDUS.parade as Rendu;

const RENDU: Rendu = PARADE;

export const ecran: Ecran = {
  dit: "L'espace de « parade » (#5284) : la feuille de #12, ses détails illisibles : la phrase et « Try again »",
  largeur: 1440,
  hauteur: 900,
  // La case de parade, puis le titre de la carte de #12.
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: '[data-ticket="12"] strong' }],
  donnees: () => {
    const carte = carteDe(RENDU, "parade", 12);
    return {
      maintenant: MAINTENANT,
      reponses: { demarrage: demarrage(configuration(PROJETS)), espace: [SECOND], gestesDeFiche: actionsOfCard(carte), lireDetailsDeFiche: { __rejet: "GitHub answered HTTP 502" } },
      envois: cuisine({ ...RENDUS, parade: RENDU }),
    };
  },
};
