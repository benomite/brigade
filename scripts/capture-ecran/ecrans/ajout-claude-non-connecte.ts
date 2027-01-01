// « Add a project » (#5590) : le dépôt choisi, mais Claude Code n'est pas connecté sur cet ordinateur — rien n'a démarré.
// L'écran dit pourquoi et offre « log in », que l'app lance elle-même, à côté de « Try again ».
import type { Prerequisites } from "../../../app/src/vue/bridge.d.ts";
import { configuration, cuisine, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";
import { COMPTE } from "./premier-lancement-commun.ts";

const PREREQUIS: Prerequisites = {
  ready: false,
  items: [
    { id: "git", name: "git", state: "ready" },
    { id: "gh", name: "GitHub", state: "ready", login: "chef" },
  ],
  engines: [{ id: "claude-subscription", name: "Claude (subscription)", state: "signed-out", action: { kind: "app", id: "claude-login", label: "Log in to Claude" } }],
  engine: "claude-subscription",
};

export const ecran: Ecran = {
  dit: "« Add a project » : le dépôt choisi, Claude Code pas connecté — la raison, et « log in » à côté de « Try again » (#5590)",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: "#entree-ajout" }, { cliquer: '#ajout li[data-depot="chef/cantine"] button' }],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: {
      demarrage: demarrage(configuration(PROJETS)),
      compteGitHub: COMPTE,
      depotsDuChef: { depots: [{ depot: "chef/cantine", base: "main" }, { depot: "atelier-org/escale", base: "trunk" }, { depot: "chef/calculus", base: "main" }] },
      prerequis: PREREQUIS,
      ouvrirDUneStation: { state: "login", project: "cantine", repository: "chef/cantine", cause: "login", reason: "Claude Code is not logged in on this computer: cantine cannot start until it is." },
    },
    envois: cuisine(RENDUS),
  }),
};
