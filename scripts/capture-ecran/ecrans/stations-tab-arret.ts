// L'onglet Stations de « parade », cuit par sa box : « Stop cooking here » cliqué, la confirmation s'ouvre en ligne sous la
// carte — « Stop cooking parade on parade-box? », son prix en une phrase, et ses deux réponses (#5355).
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const base = ongletDesStations("L'onglet Stations de « parade », cuit par sa box : « Stop cooking here » cliqué, la confirmation en ligne sous la carte (#5355)", { stations: [BOX, MAC], projet: CONFIE, cuit: true });

export const ecran = { ...base, etapes: [...(base.etapes ?? []), { cliquer: "p.gestes button[data-bouton=discret]" }] };
