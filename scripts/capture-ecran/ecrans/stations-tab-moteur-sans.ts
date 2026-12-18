// L'onglet Stations de « parade » (#5954), avant : parade-box, une station distante, ne publie pas de `moteur` dans son gist ; sa carte ne dit pas quel moteur cuit.
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

export const ecran = ongletDesStations("L'onglet Stations de « parade », la carte de parade-box sans moteur publié (#5954)", { stations: [BOX, MAC], projet: CONFIE });
