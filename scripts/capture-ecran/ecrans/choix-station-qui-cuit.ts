// « Choose who cooks it » (#3166), ouvert sur l'onglet Stations de « parade » qu'aucune station ne sert : cet ordinateur est
// recommandé, « MacBook-Air-de-Chef » après lui ; la box du compte, hors ligne depuis 22 min, n'est pas à choisir ici.
import type { Ecran } from "./commun.ts";
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const base = ongletDesStations("", { stations: [{ ...BOX, projets: [], etat: "hors-ligne", dit: "offline for 22 min" }, MAC], projet: { ...CONFIE, suiviPar: undefined, stations: [], cuitSur: null } as never, ici: true });

export const ecran: Ecran = {
  ...base,
  dit: "« Choose who cooks it » ouvert sur l'onglet Stations d'un projet que personne ne cuit (#3166, #5326)",
  etapes: [...(base.etapes ?? []), { cliquer: ".haut-des-stations .gestes .action:last-child button" }],
};
