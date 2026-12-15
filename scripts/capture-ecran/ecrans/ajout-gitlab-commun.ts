// « Add a project » sur GitLab (#5759) : ce que le `glab` de ce poste rend, figé — son compte et ses projets (`depotsGitLab`).
import { configuration, cuisine, demarrage, type Donnees, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";
import { COMPTE } from "./premier-lancement-commun.ts";

export const PROJETS_GITLAB = [{ depot: "chef/cantine-gl", base: "main" }, { depot: "atelier/escale/carte", base: "trunk" }, { depot: "chef/calculus-gl", base: "main" }];

// L'écran d'ajout, GitLab choisi : `gitlab` est ce que le pont rend à la lecture du compte et des projets.
export const ajoutGitLab = (gitlab: Record<string, unknown>): Donnees => ({
  maintenant: MAINTENANT,
  reponses: { demarrage: demarrage(configuration(PROJETS)), compteGitHub: COMPTE, depotsDuChef: { depots: [{ depot: "chef/cantine", base: "main" }] }, ...gitlab },
  envois: cuisine(RENDUS),
});

export const CHOISIR_GITLAB = [{ cliquer: "#entree-ajout" }, { cliquer: '[aria-label="Where the project lives"] button[aria-pressed="false"]' }];
