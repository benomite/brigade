// Ce que les écrans du déménagement partagent (#1095) : « parade », confié par l'app à deux stations
// appairées — la box, toujours allumée, et ce Mac —, et où il cuit, tel que leurs suivis le disent.
// L'espace s'ouvre sur sa case de la barre, comme `espace-projet`.
import type { Terminal } from "../../../app/src/terminals.ts";
import { machineProposed, calibrationRecommended, type ProjectSeen, type SeenOfProjects } from "../../../app/src/projects/projects.ts";
import type { StationVue, SeenOfStations } from "../../../app/src/stations/stations.ts";
import { configuration, cuisine, demarrage, type Donnees, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "thread resumed: yesterday's session", arrete: false };
const ECRAN_DU_SECOND = ["\x1b[1msecond · parade\x1b[0m", "", "  /brigade:second — rail read at 10:04", "", "\x1b[2m> \x1b[0m"].join("\r\n");

const BOX: StationVue = { id: "box", nom: "box", machine: "Debian 12 · 8 cores", coeurs: 8, etat: "en-ligne", ligne: "online · 2 projects: parade, cantine", dit: "online", version: "", projets: ["cantine"], max: null };
const MAC: StationVue = { id: "macbook", nom: "macbook", machine: "macOS 15 · 10 cores", coeurs: 10, etat: "en-ligne", ligne: "online · no project", dit: "online", version: "", projets: [], max: null };
const STATIONS: SeenOfStations = { a: MAINTENANT, stations: [BOX, MAC] };

const station = (id: string, nom: string) => ({ id, nom, etat: "servi" as const, dit: `served by ${nom}`, autoriser: [] });
// parade cuit sur la box, ou sur ce Mac : les deux le servent, de la même façon.
export const SUR_LA_BOX: ProjectSeen = { nom: "parade", depot: "benomite/parade", base: "main", suiviPar: { id: "box", nom: "box" }, stations: [station("box", "box"), station("macbook", "macbook")], servi: null, cuitSur: { id: "box", nom: "box", ici: false }, demenagement: null };
export const SUR_CE_MAC: ProjectSeen = { ...SUR_LA_BOX, suiviPar: { id: "macbook", nom: "macbook" }, stations: [station("macbook", "macbook"), station("box", "box")], cuitSur: { id: "macbook", nom: "macbook", ici: true } };

// Les données d'un écran : parade tel que `projet` le dit ; `reponses`, ce que les gestes rendent.
export function donnees(projet: ProjectSeen, reponses: Record<string, unknown> = {}): Donnees {
  // La carte d'une station n'existe que si la station dit servir le projet (`StationVue.projets`) : sur ce Mac, c'est lui qui le dit.
  const stations: SeenOfStations = projet.cuitSur?.id === "macbook" ? { a: MAINTENANT, stations: [BOX, { ...MAC, projets: ["parade"], max: "connectee" }] } : STATIONS;
  const envois = cuisine(RENDUS);
  const vu: SeenOfProjects = { a: MAINTENANT, projets: [projet], locale: "macbook", recommandee: "box", avertissements: {}, machines: { box: machineProposed(BOX), macbook: machineProposed(MAC) }, calibrage: calibrationRecommended([]) };
  return {
    maintenant: MAINTENANT,
    reponses: { demarrage: { ...demarrage(configuration(PROJETS), (nom) => nom === "parade" && projet.cuitSur?.ici === true), stations, projetsDesStations: vu }, espace: [SECOND], ...reponses },
    envois: { ...envois, regarder: { ...envois.regarder, parade: [...(envois.regarder.parade ?? []), { sur: "surSortie", args: [SECOND.id, ECRAN_DU_SECOND] }] } },
  };
}

export const OUVRIR = { cliquer: '#projets > button[title^="parade — "]' };
export const ONGLET_STATIONS = { cliquer: "#onglets-du-projet button:nth-child(2)" };
export const DEMENAGER = { cliquer: ".carte-de-station .gestes .action:first-child > button" };
