// L'onglet Settings de « parade » (#5355) : ses rangées de réglage et leurs interrupteurs, à la taille de la fenêtre.
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

export const ecran: Ecran = {
  dit: "L'onglet Settings de « parade » (#5355) : ses rangées de réglage et leurs interrupteurs",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: "#onglets-du-projet button:nth-child(5)" }],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration([PROJETS[0]!, PROJETS[1]!])), espace: [] }, envois: cuisine(RENDUS) }),
};
