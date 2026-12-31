import type { StationVue } from "../../../app/src/stations/stations.ts";
import type { Ecran } from "./commun.ts";
import { ecran as withNoStation } from "./installation-projet-sans-station.ts";
import { BOX } from "./stations-tab-commun.ts";

const SERVER: StationVue = { ...BOX, projets: ["parade"], ligne: "online · 1 project: parade" };
const NAS: StationVue = { ...BOX, id: "gnas", nom: "nas", projets: [], ligne: "online · no project", refusals: [{ repo: "chef/cantine", reason: "it cannot read chef/cantine: Repository not found." }] };

export const ecran: Ecran = {
  ...withNoStation,
  dit: "« Which station serves chef/cantine? » offers parade-box, a station of the account, next to this computer; nas cannot read the repository and says so (#6707)",
  donnees: () => {
    const donnees = withNoStation.donnees();
    const { demarrage } = donnees.reponses as { demarrage: Record<string, unknown> & { stations: { a: string } } };
    return { ...donnees, reponses: { ...donnees.reponses, demarrage: { ...demarrage, stations: { ...demarrage.stations, stations: [SERVER, NAS] } }, moteursDuProjet: ["claude-subscription"] } };
  },
};
