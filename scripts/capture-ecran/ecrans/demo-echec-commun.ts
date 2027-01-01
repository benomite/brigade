// L'accueil sans projet après la feuille de bienvenue, sur l'offre de démo dont on clique « Create the demo » (#5623) : ce que `creerLaDemo` répond
// (`CreatedDemo`, app/src/demo/demo.ts) fait la carte d'échec.
import type { Prerequisites } from "../../../app/src/vue/bridge.d.ts";
import { configuration, demarrage, type Ecran, MAINTENANT } from "./commun.ts";

export const PRET: Prerequisites = {
  ready: true,
  items: [
    { id: "git", name: "Git", state: "ready" },
    { id: "gh", name: "GitHub", state: "ready", login: "chef" },
  ],
  engines: [{ id: "claude-subscription", name: "Claude (subscription)", state: "ready" }],
  engine: "claude-subscription",
};

export function demoRefusee(dit: string, reponse: unknown, largeur = 1440, hauteur = 900): Ecran {
  return {
    dit,
    largeur,
    hauteur,
    etapes: [{ cliquer: "#bienvenue button.recommande" }, { cliquer: ".demo button.recommande" }],
    donnees: () => ({ maintenant: MAINTENANT, reponses: { demarrage: demarrage(configuration([])), prerequis: PRET, creerLaDemo: reponse }, envois: {} }),
  };
}
