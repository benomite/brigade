// #5637: the board of « parade » with an epic the supervisor parked, beside a parked child and a lone parked ticket: the epic is a
// card of Parked too, and Parked counts the three.
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";
import { rendu } from "./projet-5637-commun.ts";

const parade = await rendu("chef/parade", [
  { number: 40, title: "Epic: Pay by card", labels: ["epic", "parked"], parked: "Parked for the supervisor: the payment provider's sandbox refuses the station's key" },
  { number: 41, title: "Card form", labels: ["fire", "parked"], body: "The card form.\n\nEpic: #40", parked: "Parked for the supervisor: refused 3 times. Last reason: no test for the expired card" },
  { number: 42, title: "Export the journal as CSV", labels: ["fire", "prio:2"] },
  { number: 43, title: "Make the greeting friendlier", labels: ["fire", "try:2", "parked"], parked: "Parked for the supervisor: its take failed 3 times. Last reason: the kitchen could not create the ticket's worktree" },
]);

export const ecran: Ecran = {
  dit: "The board of « parade »: a parked epic is a card of Parked too, and Parked counts every parked ticket (#5637)",
  largeur: 2000,
  hauteur: 720,
  etapes: [{ cliquer: '#projets > button[title^="parade — "]' }],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration(PROJETS)) }, envois: cuisine({ ...RENDUS, parade }) }),
};
