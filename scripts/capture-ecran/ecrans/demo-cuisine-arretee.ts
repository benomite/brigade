// La démo, sous son étape « Queued », quand la cuisine de ce Mac est arrêtée (#5638) : rien ne prendra le ticket ; la carte le dit,
// la cause au survol, avec « Start it again » — l'accueil ne dit pas « idle » du dépôt de la démo.
import type { Project } from "../../../app/src/config.ts";
import { forTheBar } from "../../../app/src/bar.ts";
import { configuration } from "./commun.ts";
import { demoSuivie } from "./demo-garee.ts";

const DEMO: Project[] = [{ nom: "brigade-demo", dossier: "/Users/chef/.config/brigade/station/brigade-demo/depot", depot: "chef/brigade-demo" }];
const ARRETEE = "this computer's kitchen is stopped — the background station could not be launched — ENOENT: no such file or directory, open '/Users/chef/.config/brigade/station/remplacement.verrou'";

export const ecran = demoSuivie(
  "La démo sous « Queued », la cuisine de ce Mac arrêtée (#5638) : la carte le dit, avec « Start it again » ; le dépôt de la démo dit « kitchen stopped », jamais « idle »",
  { state: "ready", repository: "chef/brigade-demo", issue: { url: "https://github.com/chef/brigade-demo/issues/1" } },
  { state: "followed", step: "queued" },
  {
    apres: {
      creerLaDemo: [
        { sur: "surConfiguration", args: [forTheBar(configuration(DEMO), () => true, () => true, () => false, () => null, () => null, () => ARRETEE), []] },
        { sur: "surAccueil", args: [{ projets: [{ nom: "brigade-demo", ton: "vert", dit: "nothing cooking, nothing waits for you", survol: "read at 10:04 — open it to act" }] }] },
      ],
    },
  },
);
