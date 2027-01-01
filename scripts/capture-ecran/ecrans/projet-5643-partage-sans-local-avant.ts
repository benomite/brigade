// The desktop home with no project on this computer and one project from the shared list (#5643), as the bar was drawn before:
// the dashed tile of the shared project stands in the sidebar, though the newcomer added nothing.
import type { Followed } from "../../../app/src/shared-list/follow.ts";
import type { Prerequisites } from "../../../app/src/vue/bridge.d.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";

export const PARTAGES: Followed["partages"] = [{ id: "1001", nom: "acme/widgets", sigle: "BRI" }];

// Everything the welcome waits for is ready: the window opens on the home, not on the welcome.
export const PRETS: Prerequisites = {
  ready: true,
  items: [
    { id: "git", name: "Git", state: "ready" },
    { id: "gh", name: "GitHub", state: "ready", login: "chef" },
  ],
  engines: [{ id: "claude-subscription", name: "Claude (subscription)", state: "ready" }],
  engine: "claude-subscription",
};

export const suivie = (suivi: Followed) => {
  const debut = demarrage(configuration([]));
  return { ...debut, configuration: { ...debut.configuration, ...suivi } };
};

export const ecran: Ecran = {
  dit: "The desktop home, no project on this computer, one shared project: its dashed tile stands in the sidebar (the bar before #5643)",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: "#bienvenue button" }],
  donnees: () => ({ maintenant: MAINTENANT, reponses: { prerequis: PRETS, demarrage: suivie({ partages: PARTAGES }) }, envois: cuisine({}) }),
};
