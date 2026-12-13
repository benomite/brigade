// L'accueil quand la cuisine de ce Mac est arrêtée et que l'app a cessé de la relancer (#5638) : « parade », qu'elle cuit, n'est pas
// dit « idle » même si son tableau ne dit rien ; la tête le dit, la cause au survol, avec « Start it again ». « cantine », sur sa box, n'est
// pas concerné.
import { forTheBar } from "../../../app/src/bar.ts";
import { configuration, demarrage, type Ecran, MAINTENANT } from "./commun.ts";
import { PROJETS } from "./cuisine-figee.ts";

const ICI = (nom: string) => nom === "parade";
const ARRETEE = "this computer's kitchen is stopped — the background station could not be launched — ENOENT: no such file or directory, open '/Users/chef/.config/brigade/station/remplacement.verrou'";
const REPOS = { ton: "vert" as const, dit: "nothing cooking, nothing waits for you", survol: "read at 10:04 — open it to act" };

export const ecran: Ecran = {
  dit: "L'accueil, la cuisine de ce Mac arrêtée (#5638) : « parade », qu'elle cuit, dit « kitchen stopped », jamais « idle », et la tête offre « Start it again »",
  largeur: 1440,
  hauteur: 900,
  etapes: [],
  donnees: () => ({
    maintenant: MAINTENANT,
    reponses: { demarrage: { ...demarrage(configuration(PROJETS), ICI, false), configuration: forTheBar(configuration(PROJETS), () => true, ICI, () => false, () => null, () => null, () => ARRETEE), accueil: { projets: PROJETS.map(({ nom }) => ({ nom, ...REPOS })) } } },
    envois: {},
  }),
};
