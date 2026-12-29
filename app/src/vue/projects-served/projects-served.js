// @ts-check

import { created } from "../components/element/element.js";
import { hover } from "../components/hover/hover.js";
import { lineError } from "../components/line-error/line-error.js";
import { rowOfSetting } from "../components/setting/setting.js";
import { lineEmpty } from "../components/line-empty/line-empty.js";
import { THIS_COMPUTER, NOT_REACHED, READING } from "../lexicon/lexicon.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ depots: string[] } | { refus: string }} ReadOfProjectsServed */
/**
 * @typedef {{
 *   projetsServis?(): Promise<ReadOfProjectsServed | undefined>,
 *   servirUnProjet?(repository: string, served: boolean): Promise<ReadOfProjectsServed>,
 * }} BridgeOfProjectsServed
 */
/** @typedef {{ nom: string, depot?: string }} ProjectOfTheApp */
/** @typedef {{ lecture?: ReadOfProjectsServed }} StateOfProjectsServed */

export const TITLE = (/** @type {string} */ here) => `projects ${here} serves`;
export const NO = (/** @type {string} */ here) => `${here} serves no project`;
export const SERVES = (/** @type {number} */ howMany) => (howMany === 1 ? "serves 1 project" : `serves ${howMany} projects`);
export const HELP = (/** @type {string} */ here) =>
  `${here}'s station cooks only the projects on this list, straight from GitHub: it clones each one on ${THIS_COMPUTER} and takes its tickets. With none, it takes no ticket. A project is added or removed on its Stations tab.`;
export const SERVED = "served";
export const NOT_SERVED = "not served";
export const WITHOUT_REPOSITORY = "The app does not know this project's GitHub repository: add it again from its repository to serve it here.";
export const OUTSIDE_OF_THE_APP = "Not one of this app's projects: the station serves it because it is on its list. It changes from its Stations tab once it is one of the app's projects.";
export const UNREADABLE = NOT_REACHED("projects served here");

const key = (/** @type {string} */ repository) => repository.toLowerCase();

/** @param {string} refusal */
export function refusalSays(refusal) {
  const [line = refusal, ...suite] = refusal.split(" — ");
  return { ligne: `nothing was written: ${line.replace(/^brigade: /, "")}`, detail: suite.join(", ") };
}

/** @param {{ pont: BridgeOfProjectsServed, rendre: () => void }} options */
export function holdTheProjectsServed({ pont: bridge, rendre: render }) {
  /** @type {StateOfProjectsServed | undefined} */
  let state;
  let tour = 0;

  async function read() {
    const itsOwn = ++tour;
    if (typeof bridge.projetsServis !== "function") {
      state = undefined;
      return render();
    }
    /** @type {ReadOfProjectsServed | undefined} */
    const readEntry = await bridge.projetsServis().catch((error) => ({ refus: error instanceof Error ? error.message : String(error) }));
    if (itsOwn !== tour) return;
    if (readEntry === undefined) state = undefined;
    else {
      state ??= {};
      state.lecture = readEntry;
    }
    render();
  }

  return {
    /** @returns {StateOfProjectsServed | undefined} */
    get etat() {
      return state;
    },
    lire: read,
  };
}

/** @param {readonly ProjectOfTheApp[]} projects @param {readonly string[]} repositories */
export function linesOfProjects(projects, repositories) {
  const servedOnes = new Set(repositories.map(key));
  const knownOnes = new Set();
  /** @type {{ nom: string, depot: string | null, servi: boolean, horsDeLApp: boolean }[]} */
  const lines = [];
  for (const project of projects) {
    const repository = project.depot?.trim() || null;
    if (repository !== null) knownOnes.add(key(repository));
    lines.push({ nom: project.nom, depot: repository, servi: repository !== null && servedOnes.has(key(repository)), horsDeLApp: false });
  }
  for (const repository of repositories) if (!knownOnes.has(key(repository))) lines.push({ nom: repository, depot: repository, servi: true, horsDeLApp: true });
  return lines;
}

/** @param {Fabrique} doc @param {{ etat: StateOfProjectsServed, projets: readonly ProjectOfTheApp[], ici: string }} quoi */
export function setTheProjectsServed(doc, { etat: state, projets: projects, ici: here }) {
  const root = created(doc, "div");
  root.className = "projets-servis";
  root.ariaLive = "polite";
  const readEntry = state.lecture;
  const repositories = readEntry !== undefined && "depots" in readEntry ? readEntry.depots : undefined;

  /** @type {any[]} */
  let value;
  if (readEntry === undefined) value = [created(doc, "span", READING)];
  else if (repositories === undefined) value = [lineError(doc, UNREADABLE, "refus" in readEntry ? readEntry.refus : "")];
  else if (repositories.length === 0) {
    const no = lineEmpty(doc, NO(here), { classe: "aucun", balise: "strong" });
    value = [no, hover(doc, HELP(here))];
  } else value = [created(doc, "span", SERVES(repositories.length)), hover(doc, HELP(here))];
  const head = rowOfSetting(doc, { nom: TITLE(here), valeur: value, classe: "tete" });
  root.append(head);
  if (repositories === undefined) return root;

  for (const line of linesOfProjects(projects, repositories)) {
    /** @type {any} */
    let repositorySays;
    if (!line.horsDeLApp && line.depot !== null) {
      repositorySays = created(doc, "small", line.depot);
      repositorySays.className = "mono depot";
    }
    /** @type {any[]} */
    const isWorth = [];
    if (line.depot === null) isWorth.push(created(doc, "span", "–"), hover(doc, WITHOUT_REPOSITORY));
    else {
      const word = created(doc, line.servi ? "strong" : "span", line.servi ? SERVED : NOT_SERVED);
      if (line.servi) word.className = "servi";
      else word.className = "pas-servi";
      isWorth.push(word);
      if (line.horsDeLApp) isWorth.push(hover(doc, OUTSIDE_OF_THE_APP));
    }
    const rank = rowOfSetting(doc, { nom: line.nom, valeur: isWorth });
    if (repositorySays !== undefined) rank.children[0].append(repositorySays);
    if (line.horsDeLApp) rank.children[0].className = "nom mono";
    rank.dataset.projet = line.nom;
    root.append(rank);
  }
  return root;
}
