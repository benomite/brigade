// #5637: Home with the demo project alone, its only ticket parked for the supervisor: its row says the ticket is parked, its pill
// is not `idle`, and the head never says no ticket waits. The row is what main.ts tells Home (home.ts) of the same reading.
import { holdHome } from "../../../app/src/home.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { DEMO_GAREE, rendu } from "./projet-5637-commun.ts";

const demo = await rendu("chef/brigade-demo", [DEMO_GAREE]);
const envois = cuisine({ "brigade-demo": demo });
const accueil = holdHome({ projets: () => [{ nom: "brigade-demo" }] }).faits({ projet: "brigade-demo", demande: 0, a: MAINTENANT, sorties: [{ commande: "facts", texte: JSON.stringify(demo.facts) }] });

export const ecran: Ecran = {
  dit: "Home with the demo project alone, its only ticket parked: the row and the head say a ticket is parked, never idle (#5637)",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration([{ nom: "brigade-demo", dossier: "/Users/chef/code/brigade-demo", couleurs: { onglet: "#4fc7b5", accent: "#4fc7b5" } }])) }, envois: { ...envois, faits: [...envois.faits, { sur: "surAccueil", args: [accueil] }] } }),
};
