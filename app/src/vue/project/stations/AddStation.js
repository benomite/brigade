// @ts-check

/** @typedef {import("../../projects-served/projects-served.js").ReadOfProjectsServed} ReadOfProjectsServed */
/** @typedef {{ ouvert: boolean, enCours?: string, refus?: { ligne: string, detail: string }, fait?: string, absente?: true, ici?: true }} StateOfTheAddition */
/** @typedef {{ projet: string, ici: string, iciOffert: boolean }} DataOfTheStep */
/** @typedef {{ servirIci: () => void, annuler: () => void }} ActionsOfTheStep */

export const HERE = "ici";
const DONE_HERE = (/** @type {string} */ name, /** @type {string} */ project) => `${name} now serves ${project}.`;
const NOT_GUARD = (/** @type {string} */ here, /** @type {string} */ repository) => `${here}'s station did not keep ${repository} in the projects it serves`;
/**
 * @param {StateOfTheAddition} etat
 * @param {string} project
 */
export const DONE_SAYS = ({ fait: done = "" }, project) => DONE_HERE(done, project);

/** @param {{ servirIci: (repository: string) => Promise<ReadOfProjectsServed>, rendre: () => void, }} options */
export function holdTheAdditionOfStation({ servirIci: serveHere, rendre: render }) {
  let project = "";
  /** @type {StateOfTheAddition} */
  let state = { ouvert: false };

  /**
   * @param {string} forIt
   * @param {StateOfTheAddition} fresh
   */
  const set = (forIt, fresh) => {
    project = forIt;
    state = fresh;
    render();
  };
  /**
   * @param {string} forIt
   * @param {string} key
   * @param {string} name
   * @param {() => Promise<{ refus: string, detail?: string } | object>} write
   * @param {boolean} [absent]
   */
  const choice = (forIt, key, name, write, absent = false) => {
    if (project !== forIt || !state.ouvert || state.enCours !== undefined) return;
    set(forIt, { ouvert: true, enCours: key });
    void write()
      .catch((error) => ({ refus: "the app failed while saving", detail: error instanceof Error ? error.message : String(error) }))
      .then((rendered) => {
        if (project !== forIt) return;
        if ("refus" in rendered) {
          const [line = rendered.refus, ...suite] = rendered.refus.replace(/^brigade: /, "").split(" — ");
          return set(forIt, { ouvert: true, refus: { ligne: `nothing was written: ${line.replace(/^not saved: /, "")}`, detail: [...suite, ...("detail" in rendered && rendered.detail !== undefined ? [rendered.detail] : [])].join(", ") } });
        }
        set(forIt, { ouvert: false, fait: name, ...(absent ? { absente: /** @type {const} */ (true) } : {}), ...(key === HERE ? { ici: /** @type {const} */ (true) } : {}) });
      });
  };

  return {
    /**
     * @param {string} forIt
     * @returns {StateOfTheAddition}
     */
    etatDe: (forIt) => (forIt === project ? state : { ouvert: false }),
    /** @param {string} forIt */
    ouvrir: (forIt) => set(forIt, { ouvert: true }),
    /** @param {string} forIt */
    annuler: (forIt) => {
      if (forIt === project && state.enCours === undefined) set(forIt, { ouvert: false });
    },
    /**
     * @param {string} forIt
     * @param {string} repository
     * @param {string} here
     */
    servirIci: (forIt, repository, here) =>
      choice(forIt, HERE, here, async () => {
        const rendered = await serveHere(repository);
        return "depots" in rendered && !rendered.depots.some((served) => served.toLowerCase() === repository.toLowerCase()) ? { refus: NOT_GUARD(here, repository) } : rendered;
      }),
  };
}
