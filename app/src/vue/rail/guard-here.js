// @ts-check
// Cet ordinateur choisi pour un projet réglé pour cuire sur un serveur : d'abord le dire, puis demander confirmation.
/** @param {() => void} rest repose l'onglet Stations */
export function holdGuardHere(rest) {
  /** @type {{ projet: string, serveur: string, partir: () => void } | undefined} */
  let warnedHere;
  return {
    /** @param {{ nom: string }} project @param {{ nom: string } | undefined} server @param {() => void} go */
    guardHere(project, server, go) {
      if (server === undefined) return go();
      warnedHere = { projet: project.nom, serveur: server.nom, partir: go };
      rest();
    },
    warned: () => warnedHere,
    confirm() {
      const go = warnedHere?.partir;
      warnedHere = undefined;
      go?.();
    },
    giveUp() {
      warnedHere = undefined;
      rest();
    },
  };
}
