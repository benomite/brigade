// @ts-check

/** @param {{ pont: { moteursDuProjet?: (project: string) => Promise<string[] | null> }, rest: () => void }} env */
export function holdTheEnginesAllowed({ pont: bridge, rest }) {
  /** @type {Map<string, readonly string[] | null>} */
  const read = new Map();
  return {
    /** @param {string} project */
    of(project) {
      if (!read.has(project)) {
        read.set(project, null);
        void bridge.moteursDuProjet?.(project).then((engines) => {
          read.set(project, engines);
          rest();
        });
      }
      return read.get(project) ?? null;
    },
    /** @param {string} project */
    forget: (project) => void read.delete(project),
  };
}
