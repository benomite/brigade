// @ts-check
/** @param {string} command */
export function nameOfStep(command) {
  return `the station's “${command.split(" ").filter((m, i, all) => !all.slice(0, i + 1).some((t) => /^[-<]/.test(t))).join(" ")}” step`;
}
