// @ts-check
// Un geste, tel que la vue le nomme : par son nom d'étape entre guillemets, jamais par la commande qui le lance.
/** @param {string} command */
export function nameOfStep(command) {
  return `the station's “${command.split(" ").filter((m, i, all) => !all.slice(0, i + 1).some((t) => /^[-<]/.test(t))).join(" ")}” step`;
}
