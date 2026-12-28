// L'espace de « parade », la feuille de #12 ouverte (#4045) : la vie du ticket sur une ligne, deux essais renvoyés, le
// second essai du cook montré d'un clic sur son tronçon (sa durée, ses tokens).
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import type { Event } from "../../../app/src/details-github.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "thread resumed: yesterday's session", arrete: false };
const RENDU = RENDUS.parade as Rendu;
const VIE: Event[] = [
  { event: "filed", at: "2026-11-02T09:12:00Z" },
  { event: "qualified", at: "2026-11-02T10:00:00Z" },
  { event: "taken", at: "2026-11-03T08:00:00Z", tokens: 420_000 },
  { event: "delivered", at: "2026-11-03T09:40:00Z", tokens: 60_000 },
  { event: "sent back", at: "2026-11-03T10:05:00Z", try: 1 },
  { event: "taken", at: "2026-11-04T13:00:00Z", try: 2, tokens: 380_000 },
  { event: "delivered", at: "2026-11-04T14:10:00Z", tokens: 50_000 },
  { event: "sent back", at: "2026-11-04T14:30:00Z", try: 2 },
];

export const ecran: Ecran = {
  dit: "L'espace de « parade » (#4045) : la feuille de #12, sa vie sur une ligne, le second essai du cook montré",
  largeur: 1440,
  hauteur: 900,
  // La case de parade, le titre de la carte de #12, puis le tronçon du second essai du cook.
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: '[data-ticket="12"] .board-card-title' }, { cliquer: "#feuille .frise .troncon:nth-child(6)" }],
  donnees: () => {
    const carte = carteDe(RENDU, "parade", 12);
    return {
      maintenant: MAINTENANT,
      reponses: { demarrage: demarrage(configuration(PROJETS)), espace: [SECOND], gestesDeFiche: actionsOfCard(carte), lireDetailsDeFiche: { history: VIE, asks: "The SIRET field refuses a number that fails the Luhn check, and says why under the field.", refusal: "The error shows above the form, not under the field.", waitsFor: [9] } },
      envois: cuisine({ ...RENDUS, parade: RENDU }),
    };
  },
};
