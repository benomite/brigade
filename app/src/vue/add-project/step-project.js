// @ts-check

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ depot: string, base: string }} Repository */
/** @typedef {{ depot: string, base: string } | { refus: string }} Resolved */

export const EXPECTED = "Pick the repository of the project you add, or paste any repository.";
export const SEARCH = "search your repositories";
export const PASTE = "paste a GitHub URL or owner/repo";
export const ADD = "add";
export const NO = "No repository matches.";
export const NOT_ONE_REPOSITORY = "That is not a GitHub repository: paste a URL like https://github.com/owner/repo, or owner/repo.";

const NAME = "[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?";
const REPOSITORY = "[A-Za-z0-9._-]+";
const SHAPE = new RegExp(`^(${NAME})/(${REPOSITORY})$`);
const SUFFIX_GIT = /\.git$/;

/**
 * @param {string} text
 * @returns {string | null}
 */
export function repositoryPastesBy(text) {
  let raw = text.trim();
  const url = /^(?:https?:\/\/)?(?:www\.)?github\.com\/(.*)$/i.exec(raw);
  if (url !== null) raw = (url[1] ?? "").split(/[?#]/)[0]?.split("/").slice(0, 2).join("/") ?? "";
  raw = raw.replace(SUFFIX_GIT, "");
  const shape = SHAPE.exec(raw);
  if (shape === null || shape[2] === "." || shape[2] === "..") return null;
  return `${shape[1]}/${shape[2]}`;
}

/**
 * @param {readonly Repository[]} repositories
 * @param {string} search
 */
export function filter(repositories, search) {
  const wanted = search.trim().toLowerCase();
  return wanted === "" ? [...repositories] : repositories.filter(({ depot: repository }) => repository.toLowerCase().includes(wanted));
}

