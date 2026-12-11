// The welcome of the first opening (#5594): no project yet, Claude logged out. Each prerequisite with its state, and the
// `Log in to Claude` button on the missing one.
import type { Prerequisites } from "../../../app/src/vue/bridge.d.ts";
import { configuration, demarrage, type Ecran, MAINTENANT } from "./commun.ts";

const PREREQUIS: Prerequisites = {
  ready: false,
  items: [
    { id: "git", name: "Git", state: "ready" },
    { id: "gh", name: "GitHub", state: "ready", login: "chef" },
    { id: "claude", name: "Claude Code", state: "signed-out", action: { kind: "app", id: "claude-login", label: "Log in to Claude" } },
  ],
};

export const ecran: Ecran = {
  dit: "The welcome of the first opening: no project yet, the prerequisites with their state, and `Log in to Claude` on the missing one (#5594)",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: demarrage(configuration([])), prerequis: PREREQUIS },
    envois: {},
  }),
};
