// @ts-check
// Where the Agents tab's agents come from: the bridge's `agentsAtWork`, answered from GitHub alone (team-of-the-box.ts), and
// `openAgentLink`, which opens a ticket that reading gave. The view calls them through the `source` object at each use: a test
// puts a fake in its place.

/** @typedef {{ ticket: number, url: string }} Ticket */
/** @typedef {Ticket & { since: string | null, station: string | null }} Work */
/** @typedef {Ticket & { at: string, words: string }} Action */
/** @typedef {{ last: { ticket: number, at: string, url: string } | null, station: boolean, reason: string | null }} CloserState */
/** @typedef {{ agent: string, purpose: string, now: Work[], idleSince: string | null, actions: Action[], closer?: CloserState }} Agent */
/** @typedef {{ agents: Agent[] }} Agents */

export const source = {
  /** @param {string} project @returns {Promise<unknown>} */
  lire: async (project) => {
    if (window.brigade.agentsAtWork === undefined) throw new Error("the app does not read the agents here");
    return window.brigade.agentsAtWork(project);
  },
  /** @param {string} url @returns {Promise<boolean>} */
  ouvrir: async (url) => (window.brigade.openAgentLink === undefined ? false : window.brigade.openAgentLink(url)),
};
