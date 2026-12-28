// L'espace de « parade », la feuille de #12 ouverte (#5284) : sa lecture des détails sur GitHub, lue.
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "thread resumed: yesterday's session", arrete: false };
const RENDU = RENDUS.parade as Rendu;

// L'espace de « parade », la case de parade cliquée puis `carte` (celle de #12) : ses gestes, et ce que `fiche` ajoute aux réponses.
export const ecranDeLaFicheDeParade = (dit: string, carte: string, fiche: Record<string, unknown> = {}): Ecran => ({
  dit,
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: carte }],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: demarrage(configuration(PROJETS)), espace: [SECOND], gestesDeFiche: actionsOfCard(carteDe(RENDU, "parade", 12)), ...fiche },
    envois: cuisine({ ...RENDUS, parade: RENDU }),
  }),
});

// Les détails de #12 que GitHub rend.
export const DETAILS_LUS = { history: [{ event: "filed", at: "2026-11-02T09:12:00Z" }, { event: "taken", at: "2026-11-03T08:00:00Z" }, { event: "sent back", at: "2026-11-04T14:30:00Z", try: 1 }], asks: "The SIRET field refuses a number that fails the Luhn check, and says why under the field.", refusal: "The error shows above the form, not under the field.", waitsFor: [9] };

export const ecran = ecranDeLaFicheDeParade("L'espace de « parade » (#5284) : la feuille de #12 avec ses détails lus sur GitHub", '[data-ticket="12"] .board-card-title', { lireDetailsDeFiche: DETAILS_LUS });
