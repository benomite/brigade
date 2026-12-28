// @ts-check

import { sentenceOfRefusal } from "../page-project/repository-not-prepare.js";
import { designReview } from "./design-review.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @param {{
 *   document: Document,
 *   brigade: any,
 *   place: HTMLElement,
 *   frameOfApp: HTMLElement,
 *   openers: readonly HTMLElement[],
 *   fallbackOpener: HTMLElement,
 *   repositoryOf: (project: Project) => string,
 *   narrow: () => boolean,
 *   openPr: (project: Project, ticket: number) => Promise<void>,
 *   readTheFacts: () => void,
 *   refuse: (said: string) => void,
 * }} env
 */
export function holdTheDesignReview({ document, brigade, place, frameOfApp, openers, fallbackOpener, repositoryOf, narrow, openPr, readTheFacts, refuse }) {
  /** @param {Project} project @param {number} ticket @param {Element | null} opener */
  return async function openDesign(project, ticket, opener) {
    const read = () => brigade.readDesign(project.nom, ticket).catch((/** @type {unknown} */ error) => ({ refused: sentenceOfRefusal(error) }));
    const seen = await read();
    if ("refused" in seen) return refuse(`the design review was not opened: ${seen.refused}`);
    const close = () => {
      place.replaceChildren();
      place.hidden = true;
      frameOfApp.inert = false;
      const back = /** @type {any} */ (opener !== null && openers.some((one) => one.contains(opener)) ? opener : fallbackOpener);
      back.focus?.();
    };
    const view = designReview(document, {
      project: { name: project.nom, accent: project.couleurs?.accent ?? "", repository: repositoryOf(project) },
      seen,
      phone: narrow(),
      send: async (/** @type {any} */ answer) => {
        const sent = await brigade.answerDesign(project.nom, ticket, answer);
        if ("sent" in sent) readTheFacts();
        return sent;
      },
      retry: async () => {
        const again = await read();
        if (!("refused" in again)) return view.update(again);
        view.failed(again.refused);
      },
      openPr: () => void openPr(project, ticket),
      close,
    });
    place.replaceChildren(view);
    place.hidden = false;
    frameOfApp.inert = true;
    view.focus();
  };
}
