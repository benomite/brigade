// @ts-check
import { NOT_REACHED, THIS_COMPUTER } from "../lexicon/lexicon.js";
import { holdTheProjectsServed, setTheProjectsServed } from "./projects-served.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/** @param {readonly string[]} served @param {string} repository */
export const isListed = (served, repository) => served.some((one) => one.toLowerCase() === repository.toLowerCase());

/**
 * @param {Document} document
 * @param {{
 *   pont: import("../bridge.d.ts").Bridge,
 *   section: HTMLElement,
 *   projects: () => readonly Project[],
 *   workstationName: () => string,
 *   repositoryOf: (project: Project) => string,
 *   afterSet: () => void,
 *   rest: () => void,
 * }} env
 */
export function holdTheProjectsServedHere(document, { pont: brigade, section, projects, workstationName, repositoryOf, afterSet, rest }) {
  const servedOnes = holdTheProjectsServed({
    pont: brigade,
    rendre: () => {
      set();
      rest();
    },
  });
  function set() {
    const state = servedOnes.etat;
    section.hidden = state === undefined;
    section.replaceChildren(...(state === undefined ? [] : [setTheProjectsServed(document, { etat: state, projets: projects(), ici: workstationName() })]));
    afterSet();
  }
  function repositoriesServedHere() {
    const reading = servedOnes.etat?.lecture;
    return reading !== undefined && "depots" in reading ? reading.depots : undefined;
  }
  /** @param {Project} project @returns {boolean | undefined} */
  function isServedByThisComputer(project) {
    const repository = repositoryOf(project);
    const served = repositoriesServedHere();
    if (repository === "" || served === undefined) return undefined;
    return isListed(served, repository);
  }
  /** @param {string} repository @returns {Promise<import("./projects-served.js").ReadOfProjectsServed>} */
  async function serveTheRepository(repository) {
    const rendered = (await brigade.servirUnProjet?.(repository, true)) ?? { refus: NOT_REACHED(`${THIS_COMPUTER}'s station`) };
    void servedOnes.lire();
    return rendered;
  }
  return { servedOnes, set, repositoriesServedHere, isServedByThisComputer, serveTheRepository };
}
