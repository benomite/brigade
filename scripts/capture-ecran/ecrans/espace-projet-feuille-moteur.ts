// L'espace de « parade », la feuille de #12 ouverte (#5284) : sa lecture des détails sur GitHub, lue.
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "fil repris : la session d'hier", arrete: false };
const PARADE = RENDUS.parade as Rendu;

const RENDU: Rendu = PARADE;

export const ecran: Ecran = {
  dit: "L'espace de « parade » (#5861) : la feuille de #12, livrée par Codex — une ligne dit le moteur",
  largeur: 1440,
  hauteur: 900,
  // La case de parade, puis le titre de la carte de #12.
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: '[data-ticket="12"] .board-card-title' }],
  donnees: () => {
    const carte = carteDe(RENDU, "parade", 12);
    return {
      maintenant: MAINTENANT,
      reponses: { demarrage: demarrage(configuration(PROJETS)), espace: [SECOND], gestesDeFiche: actionsOfCard(carte), lireDetailsDeFiche: { history: [{ event: "filed", at: "2026-11-02T09:12:00Z" }, { event: "taken", at: "2026-11-03T08:00:00Z" }, { event: "sent back", at: "2026-11-04T14:30:00Z", try: 1 }], asks: "The SIRET field refuses a number that fails the Luhn check, and says why under the field.", refusal: "The error shows above the form, not under the field.", waitsFor: [9], engine: "codex" } },
      envois: cuisine({ ...RENDUS, parade: RENDU }),
    };
  },
};
