import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const projet = { ...CONFIE, suiviPar: { id: "gmac", nom: "macbook" }, stations: [{ id: "gmac", nom: "macbook", etat: "servi" as const, dit: "served by macbook", autoriser: [] }], cuitSur: { id: "gmac", nom: "macbook", ici: true } };
const base = ongletDesStations("", { stations: [BOX, { ...MAC, projets: ["parade"] }], projet, ici: true, servisIci: ["chef/parade"] });
const ENGINES = [{ id: "claude-subscription", name: "Claude (subscription)" }, { id: "codex", name: "Codex" }, { id: "endpoint", name: "Model endpoint" }];

export const ecran = {
  ...base,
  dit: "L'onglet Stations de « parade », « Details » ouvert : ce Mac cuit sur un point d'accès de modèle enregistré, son modèle et son hôte, sa clé dite enregistrée, jamais montrée (#6734)",
  etapes: [...(base.etapes ?? []), { cliquer: ".carte-de-station:first-of-type details.replie summary" }],
  donnees: () => {
    const tout = base.donnees();
    tout.reponses.lireReglagesDeLaStation = { engine: "endpoint", engines: ENGINES, fallbackEngine: "claude-subscription", endpoint: { baseUrl: "https://models.example.com/v1", host: "models.example.com", model: "open-model", key: true }, cooking: { id: "endpoint", fallback: false, until: null } };
    return tout;
  },
};
