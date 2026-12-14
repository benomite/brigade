// The Agents tab of « parade » (ticket 5624): every agent of the kitchen, frozen — what it is for, what it does now (two
// cooks, the pass) or since when it is idle, and its last actions read from GitHub. The `onglet-agents*` screens start from it.
import { configuration, cuisine, demarrage, type Donnees, MAINTENANT } from "./commun.ts";
import { PROJETS, RENDUS } from "./cuisine-figee.ts";
import type { SeenOfStations } from "../../../app/src/stations/stations.ts";
import { PURPOSES, type AgentName } from "../../../app/src/team-of-the-box.ts";

const IL_Y_A = (minutes: number) => new Date(Date.parse(MAINTENANT) - minutes * 60_000).toISOString();
const lien = (n: number) => `https://github.com/chef/parade/issues/${n}`;
const fait = (minutes: number, ticket: number, words: string) => ({ at: IL_Y_A(minutes), ticket, words, url: lien(ticket) });
const sur = (ticket: number, minutes: number) => ({ ticket, since: IL_Y_A(minutes), station: "box", url: lien(ticket) });
const agent = (name: AgentName, now: ReturnType<typeof sur>[], actions: ReturnType<typeof fait>[]) => ({ agent: name, purpose: PURPOSES[name], now, idleSince: now.length === 0 ? (actions[0]?.at ?? null) : null, actions });

export const AU_TRAVAIL = {
  agents: [
    agent("manager", [], [fait(25, 4571, "qualified #4571 for opus"), fait(180, 4560, "split #4560 into #4561, #4562, #4563"), fait(240, 4570, "qualified #4570 for sonnet"), fait(250, 4569, "qualified #4569 for opus")]),
    agent("cook", [sur(4569, 42), sur(4570, 7)], [fait(7, 4570, "took #4570"), fait(42, 4569, "took #4569"), fait(50, 4561, "delivered #4561 to the pass"), fait(120, 4558, "asked the chef about #4558"), fait(190, 4557, "delivered #4557 to the pass")]),
    agent("pass", [sur(4561, 3)], [fait(60, 4557, "merged PR #4566 of #4557"), fait(130, 4555, "sent #4555 back to a cook"), fait(300, 4550, "approved PR #4552 of #4550, for the chef to merge")]),
    agent("supervisor", [], [fait(12, 4558, "parked #4558 for the chef"), fait(65, 4568, "opened #4568"), fait(185, 4549, "closed #4549"), fait(360, 4547, "parked #4547"), fait(1500, 4540, "commented on #4540")]),
    agent("closer", [], [fait(2900, 4480, "opened closing issue #4480"), fait(8700, 4420, "opened closing issue #4420")]),
  ],
};
// Nothing at work and nothing read: each agent still has its block, idle, with no action read.
export const RIEN = { agents: AU_TRAVAIL.agents.map((one) => ({ ...one, now: [], idleSince: null, actions: [] })) };

// Les données de l'écran ; `reponse` remplace ce que le pont rend pour `agentsAtWork`.
export function donnees(reponse: unknown = AU_TRAVAIL, stations?: SeenOfStations): Donnees {
  return {
    maintenant: MAINTENANT,
    reponses: { demarrage: demarrage(configuration(PROJETS), undefined, undefined, undefined, undefined, stations), agentsAtWork: reponse },
    envois: cuisine(RENDUS),
  };
}

export const OUVRIR = [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: "#onglets-du-projet > button:nth-child(3)" }];

// The closer's own block (ticket 5672): its last closing issue and why it cannot run, or what the Stations tab says when this computer's station does not serve the project (#5705).
const FERMETURE = { ticket: 4480, at: IL_Y_A(2900), url: lien(4480) };
export const avecCloser = (closer: unknown) => ({ agents: AU_TRAVAIL.agents.map((one) => (one.agent === "closer" ? { ...one, closer } : one)) });
export const RAISON = avecCloser({ last: FERMETURE, station: true, reason: "a closing issue is still open" });
export const SANS_STATION = avecCloser({ last: FERMETURE, station: false, reason: null });
export const ATTENTE = avecCloser({ last: null, station: true, reason: null });
export const VERS_CLOSER = [...OUVRIR, { defiler: ".agent:last-child" }];
// Stations read, none of them serves the project; and a phone, which has no station of its own: the box that cooks the project serves it.
export const AUCUNE_STATION: SeenOfStations = { a: MAINTENANT, stations: [] };
export const SUR_LA_BOX = avecCloser({ last: FERMETURE, station: false, reason: null });
