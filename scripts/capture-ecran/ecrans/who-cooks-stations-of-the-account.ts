import type { StationVue } from "../../../app/src/stations/stations.ts";
import type { Ecran } from "./commun.ts";
import { BOX, CONFIE, MAC, ongletDesStations } from "./stations-tab-commun.ts";

const SERVER: StationVue = { ...BOX, projets: ["cantine"], ligne: "online · 1 project: cantine" };
const NAS: StationVue = { ...BOX, id: "gnas", nom: "nas", projets: [], ligne: "online · no project", refusals: [{ repo: "chef/parade", reason: "it cannot read chef/parade: Repository not found." }] };
const PI: StationVue = { ...BOX, id: "gpi", nom: "pi", projets: [], ligne: "online · no project", moteur: { id: "codex", fallback: false, until: null } };
const base = ongletDesStations("", { stations: [SERVER, NAS, PI, MAC], projet: { ...CONFIE, suiviPar: undefined, stations: [], cuitSur: null } as never, ici: true });

export const ecran: Ecran = {
  ...base,
  dit: "« Who cooks parade? » offers parade-box, a station of the account, next to this computer; nas cannot read the repository and pi's engine is not allowed by the project, each shown with its reason (#6707)",
  etapes: [...(base.etapes ?? []), { cliquer: ".haut-des-stations .gestes .action:last-child button" }],
  donnees: () => {
    const donnees = base.donnees();
    return { ...donnees, reponses: { ...donnees.reponses, moteursDuProjet: ["claude-subscription"] } };
  },
};
