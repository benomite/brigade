// La feuille de #12 avec sa conversation avec le second (#5403), dans l'un de ses états : vide, attente, fil, erreur.
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import type { Conversation } from "../../../app/src/card-conversations.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "thread resumed: yesterday's session", arrete: false };
const RENDU = RENDUS.parade as Rendu;
const QUESTION = "Why was this sent back? What would you change first?";

export const CONVERSATIONS: Record<"vide" | "attente" | "fil" | "erreur", Conversation> = {
  vide: { messages: [], enCours: false },
  attente: { messages: [{ de: "chef", texte: QUESTION }], enCours: true },
  fil: {
    messages: [
      { de: "chef", texte: QUESTION },
      { de: "second", texte: "The refusal says the message sits above the form. I would move it under the SIRET input and keep the Luhn check as is. Two files: the form view and its test." },
      { de: "chef", texte: "Go, and keep the wording of the message." },
      { de: "second", texte: "Done on my side: the message now sits under the field, same wording. I did not touch the Luhn check." },
    ],
    enCours: false,
  },
  erreur: { messages: [{ de: "chef", texte: QUESTION }], enCours: false, erreur: "it did not start" },
};

export function feuilleConversation(dit: string, conversation: Conversation): Ecran {
  return {
    dit,
    largeur: 1440,
    hauteur: 900,
    // La case de parade, puis le titre de la carte de #12.
    etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: '[data-ticket="12"] .board-card-title' }],
    donnees: () => {
      const carte = carteDe(RENDU, "parade", 12);
      return {
        maintenant: MAINTENANT,
        reponses: {
          demarrage: demarrage(configuration(PROJETS)),
          espace: [SECOND],
          gestesDeFiche: actionsOfCard(carte),
          lireConversationDeCarte: conversation,
          lireDetailsDeFiche: { history: [{ event: "filed", at: "2026-11-02T09:12:00Z" }, { event: "taken", at: "2026-11-03T08:00:00Z" }, { event: "sent back", at: "2026-11-04T14:30:00Z", try: 1 }], asks: "The SIRET field refuses a number that fails the Luhn check, and says why under the field.", refusal: "The error shows above the form, not under the field.", waitsFor: [9] },
        },
        envois: cuisine({ ...RENDUS, parade: RENDU }),
      };
    },
  };
}
