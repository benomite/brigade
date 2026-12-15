// @ts-check
// The two services a project added from the app runs on (docs/seams.md): where its tickets live and where its code lives, GitHub or
// GitLab each. Tickets follow the code unless the chef asks for the mix; a project that says nothing is GitHub's on both.
// Pure: the add-a-project screen, the local copy, the project file, the request and the setup all read the project through it.
/** @typedef {"github" | "gitlab"} Provider */
/** @typedef {{ ticketStore: Provider, codeHost: Provider }} Services */
/** @typedef {{ provider: Provider, text: string, hover: string }} Chip */
/** @type {Services} */
export const GITHUB_ON_BOTH = { ticketStore: "github", codeHost: "github" };
/** @param {unknown} value @returns {Provider} */
export const providerNamed = (value) => (value === "gitlab" ? "gitlab" : "github");
/** @param {{ ticketStore?: unknown, codeHost?: unknown } | undefined} value @returns {Services} */
export const servicesOf = (value) => ({ ticketStore: providerNamed(value?.ticketStore), codeHost: providerNamed(value?.codeHost) });
/** @param {Services} services */
export const isMixed = (services) => services.ticketStore !== services.codeHost;
/** @param {Services} services */
export const usesGitLab = (services) => services.ticketStore === "gitlab" || services.codeHost === "gitlab";
/** @param {Provider} provider @returns {Provider} */
export const otherOf = (provider) => (provider === "gitlab" ? "github" : "gitlab");
/** @type {Record<Provider, string>} */
export const NAMES_OF_PROVIDERS = { github: "GitHub", gitlab: "GitLab" };

// A GitHub repository is `<owner>/<name>`; a gitlab.com project is its path, `<group>[/<subgroup>…]/<project>`.
const GITHUB_REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_.-]{1,100}$/;
const GITLAB_SEGMENT = /^[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,254})$/;
/** @param {string} segment */
const dotted = (segment) => segment === "." || segment === ".." || segment.endsWith(".git") || segment.endsWith(".atom");
/** @param {string} repository */
export const isGitHubRepository = (repository) => GITHUB_REPOSITORY.test(repository) && !dotted(repository.split("/")[1] ?? "");
/** @param {string} path */
export function isGitLabProject(path) {
  const segments = path.split("/");
  return segments.length >= 2 && segments.length <= 20 && segments.every((segment) => GITLAB_SEGMENT.test(segment) && !dotted(segment));
}
/** @param {Provider} provider @param {string} repository */
export const isRepositoryOf = (provider, repository) => (provider === "gitlab" ? isGitLabProject(repository) : isGitHubRepository(repository));
// The name the project takes: the last segment of its path, as the add-a-project screen has always named it.
/** @param {string} path */
export const projectNameOf = (path) => (path.split("/").at(-1) ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");

// A gitlab.com link or path, read: `https://gitlab.com/group/sub/project(.git)`, a page of it (`/-/…`), or the path itself.
/** @param {string} text @returns {string | null} */
export function gitLabProjectPastedBy(text) {
  let raw = text.trim();
  const url = /^(?:https?:\/\/)?(?:www\.)?gitlab\.com\/(.*)$/i.exec(raw);
  if (url !== null) raw = (url[1] ?? "").split(/[?#]/)[0]?.split("/-/")[0] ?? "";
  raw = raw.replace(/\/+$/, "").replace(/\.git$/, "");
  return isGitLabProject(raw) ? raw : null;
}
/** @param {string} text */
export const isGitLabLink = (text) => /^(?:https?:\/\/)?(?:www\.)?gitlab\.com\//i.test(text.trim());

// The address a copy is cloned from, and where a project is read in a browser.
/** @param {Provider} provider @param {string} repository */
export const cloneAddressOf = (provider, repository) => `https://${provider}.com/${repository}.git`;
/** @param {Provider} provider @param {string} repository */
export const pageOf = (provider, repository) => `https://${provider}.com/${repository}`;

// What the project card says: one chip when one service holds both tickets and code, two (tickets, code) when they are mixed. Words on hover.
/** @param {Services} services @returns {Chip[]} */
export function chipsOf(services) {
  if (!isMixed(services)) {
    const name = NAMES_OF_PROVIDERS[services.codeHost];
    return [{ provider: services.codeHost, text: `${name} · tickets and code`, hover: `${name} holds this project's tickets and its code` }];
  }
  return [
    { provider: services.ticketStore, text: "Tickets", hover: `The tickets are on ${NAMES_OF_PROVIDERS[services.ticketStore]}` },
    { provider: services.codeHost, text: "Code", hover: `The code is on ${NAMES_OF_PROVIDERS[services.codeHost]}` },
  ];
}
