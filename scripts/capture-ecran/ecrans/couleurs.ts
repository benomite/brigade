// La palette entière (ticket 1106) : un projet par teinte, chacun la portant en onglet et en accent —
// la barre les montre toutes, en pastille ; les réglages de « parade », ouverts, sa palette d'onglet
// dépliée, le sélecteur d'une couleur libre, et son accent dans l'espace.
import { PALETTE } from "../../../app/src/colors.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

export const projetsDeLaPalette = () =>
  PALETTE.map(({ nom, valeur }, rang) => {
    const couleurs = { onglet: valeur, accent: valeur };
    return rang === 0 ? { ...PROJETS[0]!, couleurs } : { nom, dossier: `/Users/chef/code/${nom}`, couleurs };
  });

export const ecran: Ecran = {
  dit: "The whole palette (#1106): one project per color in the bar, and the colors of “parade” under Settings, its tab's palette unfolded by Change (#6435), “other…”, and its accent in the space",
  largeur: 1440,
  hauteur: 1040,
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: "#onglets-du-projet button:nth-child(5)" }, { cliquer: "#couleurs > .reglage:first-child details > summary" }],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration(projetsDeLaPalette())), espace: [] }, envois: cuisine(RENDUS) }),
};
