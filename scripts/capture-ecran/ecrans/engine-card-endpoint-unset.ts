import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const projet = { ...CONFIE, suiviPar: { id: "gmac", nom: "macbook" }, stations: [{ id: "gmac", nom: "macbook", etat: "servi" as const, dit: "served by macbook", autoriser: [] }], cuitSur: { id: "gmac", nom: "macbook", ici: true } };
const base = ongletDesStations("", { stations: [BOX, { ...MAC, projets: ["parade"] }], projet, ici: true, servisIci: ["chef/parade"] });
const ENGINES = [{ id: "claude-subscription", name: "Claude (subscription)" }, { id: "codex", name: "Codex" }, { id: "endpoint", name: "Model endpoint" }];

export const ecran = {
  ...base,
  dit: "L'onglet Stations de « parade », « Details » ouvert : le secours est le point d'accès de modèle, pas encore donné — son adresse, son modèle, sa clé et « Try and save » (#6734)",
  etapes: [...(base.etapes ?? []), { cliquer: ".carte-de-station:first-of-type details.replie summary" }],
  donnees: () => {
    const tout = base.donnees();
    tout.reponses.lireReglagesDeLaStation = { engine: "claude-subscription", engines: ENGINES, fallbackEngine: "endpoint", endpoint: null };
    return tout;
  },
};
