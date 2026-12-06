// L'onglet Stations de « parade », cuit par ce Mac (#3746) : sa carte dit son moteur, « Engine: Claude subscription », lu de
// ses réglages — le moteur que la station de cet ordinateur a choisi (`lireReglagesDeLaStation`).
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const projet = { ...CONFIE, suiviPar: { id: "gmac", nom: "macbook" }, stations: [{ id: "gmac", nom: "macbook", etat: "servi" as const, dit: "served by macbook", autoriser: [] }], cuitSur: { id: "gmac", nom: "macbook", ici: true } };
const base = ongletDesStations("", { stations: [BOX, { ...MAC, projets: ["parade"] }], projet, ici: true, servisIci: ["chef/parade"] });

export const ecran = {
  ...base,
  dit: "L'onglet Stations de « parade », cuit par ce Mac : sa carte dit son moteur, l'abonnement Claude (#3746)",
  donnees: () => {
    const tout = base.donnees();
    tout.reponses.lireReglagesDeLaStation = { engine: "claude-subscription" };
    return tout;
  },
};
