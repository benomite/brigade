// @ts-check

// Le trait qui dit où la case glissée atterrira : sur une seule case à la fois, aucune si elle survole la sienne ou a quitté la barre.
/** @param {{ children: Iterable<Element> }} bar @param {Element | undefined} entry @param {"avant" | "apres"} or */
export function markRepository(bar, entry, or) {
  for (const other of bar.children) {
    other.classList.toggle("depot-avant", other === entry && or === "avant");
    other.classList.toggle("depot-apres", other === entry && or === "apres");
  }
}
