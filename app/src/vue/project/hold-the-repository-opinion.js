// @ts-check
import { lineReadOnly } from "../read-only/read-only.js";
import { NOT_REACHED } from "../lexicon/lexicon.js";
import { setOpinionOfTodo } from "../todo/opinion-todo.js";
import { afterTheRead, UNKNOWN, sentenceOfRefusal, setOpinionOfRepository } from "./repository-not-prepared.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */
/** @typedef {import("./repository-not-prepared.js").State} State */

/**
 * @param {Document} document
 * @param {{ pont: import("../bridge.d.ts").Bridge, band: HTMLElement, current: () => Project | undefined, itselfLit: (project: Project) => boolean, readOnlyOf: (project: Project) => string | undefined, requestsOfStation: { preparation: (project: string, step: string) => void }, setRail: (project: Project) => void, }} env
 */
export function holdTheRepositoryOpinion(document, { pont: brigade, band, current, itselfLit, readOnlyOf, requestsOfStation, setRail }) {
  /** @type {Map<string, State>} */
  const repositories = new Map();
  /** @param {Project} project */
  function setTheBand(project) {
    const opinion = opinionOfRepository(project, "page");
    const repository = readOnlyOf(project);
    const only = repository === undefined ? [] : [lineReadOnly(document, repository, (page) => void brigade.ouvrirLectureSeule?.(project.nom, page))];
    band.hidden = opinion === undefined && only.length === 0;
    band.replaceChildren(...only, ...(opinion === undefined ? [] : [opinion]));
  }
  /**
   * @param {Project} project
   * @param {"page" | "todo"} place
   */
  function opinionOfRepository(project, place) {
    if (!itselfLit(project) || project.depot === undefined || readOnlyOf(project) !== undefined) return undefined;
    const state = repositories.get(project.nom);
    if (state === undefined) {
      repositories.set(project.nom, UNKNOWN);
      void readTheRepository(project);
      return undefined;
    }
    const prepare = () => void prepareTheRepository(project);
    return place === "page" ? setOpinionOfRepository(document, "page", state, prepare) : setOpinionOfTodo(document, state, prepare);
  }
  /**
   * @param {Project} project
   * @param {State} state
   */
  function setTheRepository(project, state) {
    repositories.set(project.nom, state);
    requestsOfStation.preparation(project.nom, state.etape);
    if (current()?.nom !== project.nom) return;
    setTheBand(project);
    setRail(project);
  }
  /**
   * @param {Project} project
   * @returns {Promise<string | undefined>}
   */
  async function readTheRepository(project) {
    const read = /** @type {any} */ (brigade).checkRepoSetup;
    if (typeof read !== "function" || project.depot === undefined) return NOT_REACHED("the setup check");
    try {
      setTheRepository(project, afterTheRead(await read(project.depot)));
      return undefined;
    } catch (error) {
      repositories.delete(project.nom);
      return sentenceOfRefusal(error);
    }
  }
  /** @param {Project} project */
  async function prepareTheRepository(project) {
    const state = repositories.get(project.nom);
    const prepare = /** @type {any} */ (brigade).runRepoSetup;
    if (state === undefined || (state.etape !== "manque" && state.etape !== "refus") || typeof prepare !== "function" || project.depot === undefined) return;
    const { verif: check } = state;
    setTheRepository(project, { etape: "en-route", verif: check });
    try {
      setTheRepository(project, afterTheRead(await prepare(project.depot)));
    } catch (error) {
      setTheRepository(project, { etape: "refus", verif: check, dit: sentenceOfRefusal(error) });
    }
  }
  return { repositories, setTheBand, opinionOfRepository, readTheRepository };
}
