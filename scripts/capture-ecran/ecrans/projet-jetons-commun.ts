// The tokens band of « parade » (ticket 6595): the project page with what the bridge answers to `tokensOfProject`.
import { configuration, cuisine, demarrage, type Donnees, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

export const OUVRIR = [{ cliquer: '#projets > button[title^="parade"]' }];

export const donnees = (reponse?: unknown): Donnees => ({
  maintenant: MAINTENANT,
  reponses: { demarrage: demarrage(configuration(PROJETS), (nom) => nom === "parade"), ...(reponse === undefined ? {} : { tokensOfProject: reponse }) },
  envois: cuisine(RENDUS),
});
