// @ts-check

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {{ title: string, left: number, right: number }} Placed */

/**
 * @param {{ left: number, right: number }} row
 * @param {readonly Placed[]} columns
 */
export const hiddenColumns = (row, columns) => ({
  before: columns.filter(({ left }) => left < row.left - 0.5).map(({ title }) => title),
  after: columns.filter(({ right }) => right > row.right + 0.5).map(({ title }) => title),
});

/** @param {readonly string[]} titles */
const more = (titles) => `${titles.length} more column${titles.length === 1 ? "" : "s"}: ${titles.join(", ")}`;

/**
 * @param {Fabrique} doc
 * @param {any} grid
 */
export function lineOfHiddenColumns(doc, grid) {
  const line = doc.createElement("div");
  line.className = "colonnes-cachees";
  line.dataset.boutons = "lien";
  line.hidden = true;
  /** @param {number} direction */
  const side = (direction) => {
    const one = doc.createElement("button");
    one.dataset.bouton = "discret";
    one.addEventListener("click", () => grid.scrollBy?.({ left: direction * grid.clientWidth, behavior: "smooth" }));
    return one;
  };
  const before = side(-1);
  before.className = "avant";
  const after = side(1);
  after.className = "apres";
  line.append(before, after);
  const follow = () => {
    if (grid.getBoundingClientRect === undefined) return;
    const columns = /** @type {any[]} */ ([...grid.children]).map((column) => {
      const { left, right } = column.getBoundingClientRect();
      return { title: column.dataset.colonne, left, right };
    });
    const hidden = hiddenColumns(grid.getBoundingClientRect(), columns);
    before.hidden = hidden.before.length === 0;
    before.textContent = `‹ ${more(hidden.before)}`;
    after.hidden = hidden.after.length === 0;
    after.textContent = `${more(hidden.after)} ›`;
    line.hidden = before.hidden && after.hidden;
  };
  grid.addEventListener?.("scroll", follow, { passive: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(follow).observe(grid);
  return { line, follow };
}
