// #5637: the demo of Home, created, whose ticket the kitchen parked after its third failed take: the card says what failed, in the
// kitchen's words, then what happens next, and offers to add one's own project.
import { configuration, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PRET } from "./demo-echec-commun.ts";

export const ecran: Ecran = {
  dit: "The demo whose ticket the kitchen parked: what failed, what happens next, and « or add your own project » (#5637)",
  largeur: 1440,
  hauteur: 900,
  etapes: [{ cliquer: "#bienvenue button.recommande" }, { cliquer: ".demo button.recommande" }],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: {
      demarrage: demarrage(configuration([])),
      prerequis: PRET,
      creerLaDemo: { state: "ready", project: "brigade-demo", repository: "chef/brigade-demo", base: "main", reused: false, issue: { url: "https://github.com/chef/brigade-demo/issues/1", opened: true } },
      suivreLaDemo: { state: "followed", step: "queued", stopped: { kind: "parked", who: "the supervisor", why: "its take failed 3 times. Last reason: the kitchen could not create the ticket's worktree: fatal: not a git repository" } },
    },
    envois: {},
  }),
};
