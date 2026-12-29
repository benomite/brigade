// @ts-check

/** @typedef {{ refus: string, detail?: string }} Refusal */
/** @typedef {{ depots: string[] } | Refusal} ListWritten */
/** @typedef {{ texte: string, refus: boolean, detail: string }} Says */
/** @typedef {{ projet: string, depot: string, station: { nom: string, ici: boolean }, liste?: readonly string[], }} StopRequest */
/** @typedef {{ retirerIci(repository: string): Promise<ListWritten>, }} ActionsOfTheStop */

export const WITHOUT_ACTION = (/** @type {string} */ station) => `nothing was changed: the app has no gesture that stops ${station} from here`;
export const STILL_SERVED = (/** @type {string} */ station, /** @type {string} */ project) => `nothing was changed: ${station} still has ${project} in the projects it serves`;
export const REMOVED = (/** @type {string} */ station, /** @type {string} */ project) => `${station} no longer takes ${project}'s tickets`;
export const FAILURE = "the app failed while saving";

const alike = (/** @type {string} */ a, /** @type {string} */ b) => a.toLowerCase() === b.toLowerCase();

/**
 * @param {Refusal} rendered
 * @returns {Says}
 */
const refusalSays = (rendered) => ({ texte: `nothing was changed: ${String(rendered.refus).replace(/^not saved: /, "").replace(/^brigade: /, "")}`, refus: true, detail: rendered.detail ?? "" });

/**
 * @param {StopRequest} demande
 * @param {ActionsOfTheStop} actions
 * @returns {{ ecrire: () => Promise<Says> } | undefined}
 */
export function actionOfStop({ projet: project, depot: repository, station, liste: list }, actions) {
  const byItsList = station.ici && (list?.some((served) => alike(served, repository)) === true || list === undefined);
  if (byItsList) {
    return {
      ecrire: async () => {
        const rendered = await actions.retirerIci(repository);
        if ("refus" in rendered) return refusalSays(rendered);
        if (rendered.depots.some((served) => alike(served, repository))) return { texte: STILL_SERVED(station.nom, project), refus: true, detail: "" };
        return { texte: REMOVED(station.nom, project), refus: false, detail: "" };
      },
    };
  }
  return undefined;
}

/**
 * @param {{ ecrire: () => Promise<Says> }} action
 * @returns {Promise<Says>}
 */
export async function haltStation(action) {
  try {
    return await action.ecrire();
  } catch (error) {
    return { texte: `nothing was changed: ${FAILURE}`, refus: true, detail: error instanceof Error ? error.message : String(error) };
  }
}
