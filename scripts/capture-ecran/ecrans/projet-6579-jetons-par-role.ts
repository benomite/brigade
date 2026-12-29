import { actionsOfCard } from "../../../app/src/card-actions.ts";
import { carteDe, type Ecran, type Rendu } from "./commun.ts";
import { RENDUS } from "./cuisine-figee.ts";
import { ecranDe } from "./projet-5275.ts";

const COMMUN = ecranDe({ dit: "", jetons: true });

export const ecran: Ecran = {
  ...COMMUN,
  dit: "The board of #6579: cards carry their tokens by role as a bar, the sheet of #43 lists them",
  etapes: [...COMMUN.etapes, { cliquer: '[data-ticket="43"] .board-card-title' }],
  donnees: () => {
    const donnees = COMMUN.donnees();
    return { ...donnees, reponses: { ...donnees.reponses, gestesDeFiche: actionsOfCard(carteDe(RENDUS.parade as Rendu, "parade", 12)), lireDetailsDeFiche: { history: [] } } };
  },
};
