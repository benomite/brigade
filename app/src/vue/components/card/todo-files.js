// @ts-check

/** @typedef {import("../../../card-todo.ts").AnswerFile} AnswerFile */
/** @typedef {{ chemin: string, quoi: string }} Asked */

export const FILE_LIMIT = { bytes: 100 * 1024 * 1024, label: "100 MB" };

/** @param {number} bytes */
export function sizeSaid(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

/** @param {string} path */
const baseOf = (path) => path.slice(path.lastIndexOf("/") + 1);

/**
 * @param {string} path
 * @param {readonly AnswerFile[]} attached
 * @returns {AnswerFile | undefined}
 */
export function givenFor(path, attached) {
  return attached.find((one) => one.pour === path) ?? attached.find((one) => one.pour === undefined && one.nom === baseOf(path));
}

/**
 * @param {readonly Asked[]} asked
 * @param {readonly AnswerFile[]} attached
 * @returns {string[]}
 */
export function problemsOfFiles(asked, attached) {
  return [
    ...asked.filter(({ chemin }) => givenFor(chemin, attached) === undefined).map(({ chemin }) => `${chemin} is asked for and not given`),
    ...attached.filter(({ octets }) => octets.length > FILE_LIMIT.bytes).map(({ nom }) => `${nom} is over the ${FILE_LIMIT.label} limit of a file on GitHub`),
  ];
}
