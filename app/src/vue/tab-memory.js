// @ts-check
// L'onglet que chaque projet montre sous ses pages : le dernier ouvert, retenu dans le stockage de la vue.
const KEY_OF_TABS = "brigade.onglets-des-projets";

/**
 * @param {Pick<Storage, "getItem" | "setItem"> | undefined} storage
 * @param {readonly string[]} ids les onglets qui existent ; un autre, lu dans le stockage, est ignoré
 */
export function tabMemory(storage, ids) {
  /** @type {Map<string, string> | undefined} */
  let held;
  const retained = () => {
    if (held !== undefined) return held;
    held = new Map();
    try {
      const read = JSON.parse(storage?.getItem(KEY_OF_TABS) ?? "{}");
      for (const [name, id] of Object.entries(read ?? {})) if (ids.includes(/** @type {string} */ (id))) held.set(name, /** @type {string} */ (id));
    } catch {
      // Illisible : chaque projet s'ouvre sur son onglet par défaut, et le prochain choix le réécrit.
    }
    return held;
  };
  return {
    /** @param {string} name */
    tabOf: (name) => retained().get(name),
    /** @param {string} name @param {string} id */
    retain(name, id) {
      retained().set(name, id);
      try {
        storage?.setItem(KEY_OF_TABS, JSON.stringify(Object.fromEntries(retained())));
      } catch {
        // Sans stockage, l'onglet se retient le temps de la session.
      }
    },
  };
}
