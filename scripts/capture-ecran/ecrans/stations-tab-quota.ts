// L'onglet Stations de « parade », cuit par sa box, avec le quota GitHub du compte en tête (#3483) : 4 200 appels sur 5 000, orange
// parce que le quota est près de manquer, et son détail par station et par projet ouvert d'un clic.
import type { Facts } from "../../../app/src/facts.ts";
import type { Rendu } from "./commun.ts";
import { RENDUS } from "./cuisine-figee.ts";
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const PARADE = RENDUS.parade as Rendu;
const quotaGithub = {
  limite: "core",
  pauseJusqua: null,
  utilise: 4200,
  maximum: 5000,
  renouvellement: "2026-10-13T15:00:00Z",
  parStationEtProjet: [
    { station: "parade-box", projet: "parade", typeAppel: "read", nombre: 310 },
    { station: "parade-box", projet: "cantine", typeAppel: "write", nombre: 42 },
  ],
};
const facts = { ...PARADE.facts, quotaGithub } as unknown as Facts;

export const ecran = ongletDesStations("L'onglet Stations de « parade » avec le quota GitHub du compte en tête, près de manquer, son détail par station et par projet (#3483)", { stations: [BOX, MAC], projet: CONFIE, cuit: true, facts });
