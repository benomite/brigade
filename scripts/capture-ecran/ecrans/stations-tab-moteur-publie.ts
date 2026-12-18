// L'onglet Stations de « parade » (#5954), après : parade-box publie `moteur` dans son gist ; sa carte dit quel moteur cuit.
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

export const ecran = ongletDesStations("L'onglet Stations de « parade », la carte de parade-box avec son moteur publié (#5954)", { stations: [{ ...BOX, moteur: { id: "codex", fallback: false, until: null } }, MAC], projet: CONFIE });
