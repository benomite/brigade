// @ts-check
// The columns the row of the board hides, said above it: when the window is too narrow for the six, a line names those left
// out on each side (`‹ 1 more column: Backlog`, `2 more columns: Parked, Served ›`), and a click on one side scrolls the row
// by what it shows. The row shows whole columns only (vue.css, `.colonnes`), so a column is either in view or named here.
// This module does not touch `document`: it receives what creates an element.

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {{ title: string, left: number, right: number }} Placed */

// The titles of the columns not wholly inside the row, before it and after it; half a pixel is rounding, not a cut.
/** @param {{ left: number, right: number }} row @param {readonly Placed[]} columns */
export const hiddenColumns = (row, columns) => ({
  before: columns.filter(({ left }) => left < row.left - 0.5).map(({ title }) => title),
  after: columns.filter(({ right }) => right > row.right + 0.5).map(({ title }) => title),
});

/** @param {readonly string[]} titles */
const more = (titles) => `${titles.length} more column${titles.length === 1 ? "" : "s"}: ${titles.join(", ")}`;

/**
 * The line above the row `grid`, and `follow()`, which reads the row again: the view calls it once the row is in the page, the
 * row's scroll and a resize of the row call it themselves.
 * @param {Fabrique} doc @param {any} grid
 */
export function lineOfHiddenColumns(doc, grid) {
  const line = doc.createElement("div");
  line.className = "colonnes-cachees";
  line.dataset.boutons = "lien";
  line.hidden = true;
  /** @param {string} side @param {number} direction */
  const side = (side, direction) => {
    const one = doc.createElement("button");
    one.className = side;
    one.dataset.bouton = "discret";
    one.addEventListener("click", () => grid.scrollBy?.({ left: direction * grid.clientWidth, behavior: "smooth" }));
    return one;
  };
  const before = side("avant", -1);
  const after = side("apres", 1);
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
