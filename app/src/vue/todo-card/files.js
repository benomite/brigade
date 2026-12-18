// @ts-check
// The files of a TODO card's answer (card-todo.js): what is attached, what the card asks for and whether each is given, and what
// keeps the answer from leaving. Pure: no document. The destination of a file is decided by the main process (card-todo.ts,
// `answerRead`); `givenFor` follows its rule so the field says what the check will say.

/** @typedef {import("../../card-todo.ts").AnswerFile} AnswerFile */
/** @typedef {{ chemin: string, quoi: string }} Asked */

// GitHub's limit for a file in a repository (app/src/code-host/github.ts, `GITHUB_FILE_LIMIT`): a larger one is said before sending.
export const FILE_LIMIT = { bytes: 100 * 1024 * 1024, label: "100 MB" };

/** @param {number} bytes */
export function sizeSaid(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

/** @param {string} path */
const baseOf = (path) => path.slice(path.lastIndexOf("/") + 1);

// The attached file given for an expected path: the one the chef assigned to it, else the first with no assignment named like it.
/** @param {string} path @param {readonly AnswerFile[]} attached @returns {AnswerFile | undefined} */
export function givenFor(path, attached) {
  return attached.find((one) => one.pour === path) ?? attached.find((one) => one.pour === undefined && one.nom === baseOf(path));
}

// What keeps the answer from leaving, one line each: an expected file not given, a file over the limit.
/** @param {readonly Asked[]} asked @param {readonly AnswerFile[]} attached @returns {string[]} */
export function problemsOfFiles(asked, attached) {
  return [
    ...asked.filter(({ chemin }) => givenFor(chemin, attached) === undefined).map(({ chemin }) => `${chemin} is asked for and not given`),
    ...attached.filter(({ octets }) => octets.length > FILE_LIMIT.bytes).map(({ nom }) => `${nom} is over the ${FILE_LIMIT.label} limit of a file on GitHub`),
  ];
}
