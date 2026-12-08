// @ts-check
// The TODO card where the chef answers: while the keyboard is on it, no reading redraws the project's rail. What arrives meanwhile is
// held (`gele`) and laid when the keyboard leaves it. `bon`: the card laid; `carte`: its TODO part. What the view owns comes in `env`.

/** @typedef {import("../bar.ts").Shown["projets"][number]} Project */
/** @typedef {{ projet: string, ticket: number, question: string | null | undefined, bon: HTMLElement, carte: HTMLElement, gele: boolean }} Held */

/** @param {{ rail: HTMLElement, current: () => Project | undefined, setRail: (project: Project) => void }} env */
export function heldCardOf(env) {
  /** @type {Held | undefined} */
  let held;
  /** The keyboard leaves the held card: what arrived meanwhile is laid, if `redraw`; a gesture of the card redraws by itself. @param {HTMLElement} cardItem @param {boolean} redraw */
  const release = (cardItem, redraw) => {
    if (held?.carte !== cardItem) return;
    const { projet: project, gele: frozen } = held;
    held = undefined;
    const current = env.current();
    if (redraw && frozen && current?.nom === project && !env.rail.hidden) env.setRail(current);
  };
  return {
    held: () => held,
    release,
    /** @param {string} project @param {number} ticket */
    releaseOf(project, ticket) {
      if (held?.projet === project && held.ticket === ticket) release(held.carte, false);
    },
    /** A TODO card laid is held while the keyboard is on it: its field, its choices, its buttons. `question`: the card's — undefined for a resolved card, which waits for none.
     * @param {Project} project @param {number} ticket @param {string | null | undefined} question @param {HTMLElement} entry @param {HTMLElement} cardItem */
    hold(project, ticket, question, entry, cardItem) {
      cardItem.addEventListener("focusin", () => {
        if (held?.carte !== cardItem) held = { projet: project.nom, ticket, question, bon: entry, carte: cardItem, gele: false };
      });
      cardItem.addEventListener("focusout", (event) => {
        const to = /** @type {HTMLElement | null | undefined} */ (event.relatedTarget);
        if (to != null && cardItem.contains(to)) return;
        // The keyboard goes elsewhere in the rail: the held reading waits for the next.
        release(cardItem, to == null || !env.rail.contains(to));
      });
      return cardItem;
    },
  };
}
