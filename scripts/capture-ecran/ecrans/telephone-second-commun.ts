// The Second tab of « parade » on a phone (#6672): the second runs on a station of the project, and the phone shows its terminal
// through the bridge. The `telephone-second-*` screens start from it; each differs by what the bridge answers.
import type { SeenOfStations } from "../../../app/src/stations/stations.ts";
import { configuration, cuisine, demarrage, type Donnees, type Envoi, type Etape, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-epopees.ts";
import { demarrageDuTelephone, HAUTEUR, LARGEUR } from "./telephone-commun.ts";

export const DIMENSIONS = { largeur: LARGEUR, hauteur: HAUTEUR };
export const OUVRIR: Etape[] = [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: "#onglets-du-projet > button:last-child" }];

const STATIONS: SeenOfStations = {
  a: MAINTENANT,
  stations: [
    {
      id: "gist-box",
      nom: "box",
      machine: "Debian 12 · 8 cores",
      etat: "en-ligne",
      ligne: "online · 1 project: parade",
      dit: "online",
      version: "1.0.0",
      projets: ["parade"],
      max: null,
      terminal: { port: 7443, addresses: ["192.168.1.20", "box.local"], fingerprint: "5d41402abc4b2a76b9719d911017c592" },
    },
  ],
};

const CONNEXION = 1;
const ECRAN_DU_SECOND = ["\x1b[1msecond · parade\x1b[0m", "", "  /brigade:second — rail read at 10:04", "", "\x1b[2m> \x1b[0m"].join("\r\n");
export const FRAME_DE_SORTIE: Envoi = { sur: "surTrameDuTerminal", args: [CONNEXION, { type: "output", data: ECRAN_DU_SECOND }] };
export const FRAME_DE_FIN: Envoi = { sur: "surTrameDuTerminal", args: [CONNEXION, { type: "exit", code: 0 }] };
export const REJOINT = { connexion: CONNEXION };

export function donnees(reponse: unknown, apres: Envoi[] = []): Donnees {
  const projets = demarrage(configuration(PROJETS), undefined, undefined, undefined, undefined, STATIONS);
  return {
    maintenant: MAINTENANT,
    reponses: { demarrage: { ...projets, telephone: demarrageDuTelephone({ github: { compte: "benomite" } }).telephone }, espace: [], joindreLeTerminal: reponse },
    envois: { ...cuisine(RENDUS), apres: { joindreLeTerminal: apres } },
  };
}
