// @ts-check

/**
 * @param {{ children: Iterable<Element> }} bar
 * @param {Element | undefined} entry
 * @param {"avant" | "apres"} or
 */
export function markRepository(bar, entry, or) {
  for (const other of bar.children) {
    other.classList.toggle("depot-avant", other === entry && or === "avant");
    other.classList.toggle("depot-apres", other === entry && or === "apres");
  }
}
