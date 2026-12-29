// @ts-check

export const TITLE = "Awaiting others";

/**
 * @param {import("../components/element/element.js").Fabrique} doc
 * @param {{ autres: readonly import("../../facts.ts").Card[] | undefined, cartes: (cards: import("../../facts.ts").Card[]) => HTMLElement, deplie: boolean, deplier: (opened: boolean) => void }} options
 * `cartes` : la liste de cartes que le rail dessine, pour ses propres cartes ; `deplie` : le chef l'a dépliée, et la lecture suivante
 * la garde dépliée ; `deplier` : il l'ouvre ou la referme.
 * @returns {HTMLElement | undefined}
 */
export function setTheOthers(doc, { autres: others, cartes: cards, deplie: unfolded, deplier: unfold }) {
  if (others === undefined || others.length === 0) return undefined;
  const fold = /** @type {HTMLDetailsElement} */ (doc.createElement("details"));
  fold.className = "replie autres";
  if (unfolded) fold.open = true;
  fold.addEventListener("toggle", () => unfold(fold.open === true));
  const head = doc.createElement("summary");
  head.textContent = `${TITLE} (${others.length})`;
  const list = cards([...others]);
  [...list.children].forEach((line, rank) => {
    const awaiting = doc.createElement("p");
    awaiting.className = "qui";
    awaiting.textContent = `awaits ${(others[rank]?.qui ?? []).join(", ")}`;
    line.children[0]?.after(awaiting);
  });
  fold.append(head, list);
  return fold;
}
