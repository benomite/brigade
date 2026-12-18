// L'onglet Stations de « parade », cuit par ce Mac (#5862) : le secours cuit jusqu'à une heure
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const projet = { ...CONFIE, suiviPar: { id: "gmac", nom: "macbook" }, stations: [{ id: "gmac", nom: "macbook", etat: "servi" as const, dit: "served by macbook", autoriser: [] }], cuitSur: { id: "gmac", nom: "macbook", ici: true } };
const base = ongletDesStations("", { stations: [BOX, { ...MAC, projets: ["parade"] }], projet, ici: true, servisIci: ["chef/parade"] });
const ENGINES = [{ id: "claude-subscription", name: "Claude (subscription)" }, { id: "codex", name: "Codex" }];

export const ecran = {
  ...base,
  dit: "L'onglet Stations de « parade » : le secours cuit jusqu'à une heure (#5862)",
  donnees: () => {
    const tout = base.donnees();
    tout.reponses.lireReglagesDeLaStation = { engine: "claude-subscription", engines: ENGINES, fallbackEngine: "codex", cooking: { id: "codex", fallback: true, until: new Date("2026-12-15T14:05:00").getTime() } };
    return tout;
  },
};
