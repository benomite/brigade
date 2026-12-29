// @ts-check

/** @typedef {import("../../../bar.ts").Shown["projets"][number]} Project */
/** @typedef {{ project: string, ticket: number, question: string | null | undefined, entry: HTMLElement, card: HTMLElement, frozen: boolean }} Held */

/** @param {{ rail: HTMLElement, current: () => Project | undefined, setRail: (project: Project) => void }} env */
export function heldCardOf(env) {
  /** @type {Held | undefined} */
  let held;
  /**
   * @param {HTMLElement} cardItem
   * @param {boolean} redraw
   */
  const release = (cardItem, redraw) => {
    if (held?.card !== cardItem) return;
    const { project, frozen } = held;
    held = undefined;
    const current = env.current();
    if (redraw && frozen && current?.nom === project && !env.rail.hidden) env.setRail(current);
  };
  return {
    held: () => held,
    release,
    /**
     * @param {string} project
     * @param {number} ticket
     */
    releaseOf(project, ticket) {
      if (held?.project === project && held.ticket === ticket) release(held.card, false);
    },
    /**
     * @param {Project} project
     * @param {number} ticket
     * @param {string | null | undefined} question
     * @param {HTMLElement} entry
     * @param {HTMLElement} cardItem
     */
    hold(project, ticket, question, entry, cardItem) {
      cardItem.addEventListener("focusin", () => {
        if (held?.card !== cardItem) held = { project: project.nom, ticket, question, entry, card: cardItem, frozen: false };
      });
      cardItem.addEventListener("focusout", (event) => {
        const to = /** @type {HTMLElement | null | undefined} */ (event.relatedTarget);
        if (to != null && cardItem.contains(to)) return;
        release(cardItem, to == null || !env.rail.contains(to));
      });
      return cardItem;
    },
  };
}
