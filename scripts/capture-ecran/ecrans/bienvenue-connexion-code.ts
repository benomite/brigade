// The welcome of the first opening, GitHub sign-in started (#5641): GitHub's one-time code to type on the page opened in the
// browser, and the sentence saying it is also on the clipboard.
import type { Prerequisites } from "../../../app/src/vue/bridge.d.ts";
import { configuration, demarrage, type Ecran, MAINTENANT } from "./commun.ts";

const PREREQUIS: Prerequisites = {
  ready: false,
  items: [
    { id: "git", name: "Git", state: "ready" },
    { id: "gh", name: "GitHub", state: "signed-out", action: { kind: "app", id: "github-sign-in", label: "Sign in to GitHub" } },
  ],
  engines: [{ id: "claude-subscription", name: "Claude (subscription)", state: "signed-out", action: { kind: "app", id: "claude-login", label: "Log in to Claude" } }],
  engine: "claude-subscription",
};

export const ecran: Ecran = {
  dit: "The welcome of the first opening, the GitHub sign-in started: the code to type on GitHub's page, also copied to the clipboard (#5641)",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: "[data-prerequis=gh] .geste-du-prerequis button.recommande" }],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: demarrage(configuration([])), prerequis: PREREQUIS, seConnecterAGitHub: { code: "A1B2-C3D4", page: "https://github.com/login/device", copie: true } },
    envois: {},
  }),
};
