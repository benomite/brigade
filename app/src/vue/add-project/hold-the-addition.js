// @ts-check
import { setTheScreenOfAddition, readTheProject } from "./addition.js";
import { repositoryPastesBy, NOT_ONE_REPOSITORY } from "./step-project.js";
import { gitLabProjectPastedBy, isGitLabLink, NAMES_OF_PROVIDERS, otherOf, projectNameOf } from "./services.js";

export const NOT_ONE_PROJECT = "That is not a GitLab project: paste a link like https://gitlab.com/group/project, or group/project.";
/** @param {import("./services.js").Provider} service */
export const PASTE_ON = (service) => `The tickets live on ${NAMES_OF_PROVIDERS[service]}: paste a ${NAMES_OF_PROVIDERS[service]} project.`;

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @param {Document} document
 * @param {{
 *   pont: import("../bridge.d.ts").Bridge,
 *   screen: HTMLElement,
 *   opening: ReturnType<typeof import("../project/hold-the-opening.js").holdTheOpening>,
 *   adds: () => boolean,
 *   enter: () => void,
 *   phone: () => unknown,
 *   mark: () => void,
 *   projectOf: (name: string) => Project | undefined,
 *   readOnlyOf: (project: Project) => unknown,
 *   repositories: Map<string, { etape?: string }>,
 *   readTheRepository: (project: Project) => Promise<unknown>,
 * }} env
 */
export function holdTheAddition(document, { pont: brigade, screen: addition, opening, adds, enter, phone, mark, projectOf, readOnlyOf, repositories, readTheRepository }) {
  const { first, stateOfJourney, stateOfGitLab, actionsOfFirst, accountOfJourney, gitlabOfJourney, hooks, openOfAStation } = opening;
  /** @type {Set<string>} */
  const preparationsInRead = new Set();
  /** @type {Set<string>} */
  const setupsFollowed = new Set();
  /** @param {string} name */
  function followTheSetup(name) {
    if (!setupsFollowed.has(name)) return;
    const project = projectOf(name);
    const step = repositories.get(name)?.etape;
    if (project === undefined || readOnlyOf(project) !== undefined) return;
    if (step === "prepare") return void setupsFollowed.delete(name);
    if (step === "en-route" || preparationsInRead.has(name)) return;
    preparationsInRead.add(name);
    void readTheRepository(project).finally(() => preparationsInRead.delete(name));
  }

  /** @type {import("./addition.js").StateOfTheAddition} */
  const stateOfTheAddition = { saisie: { recherche: "", colle: "" } };
  /** @type {{ depots: readonly { depot: string, base: string }[] } | { refus: string } | undefined} */
  let projectsOfGitLab;
  let readOfRepositoriesOfTheAddition = 0;
  let readOfGitLab = 0;
  /** @type {import("./addition.js").ActionsOfTheAddition} */
  const actionsOfTheAddition = {
    ...actionsOfFirst,
    choisir: (chosen) => chooseTheRepository(chosen),
    coller: (text) => void pasteOneRepository(text),
    relire: () => void readTheRepositoriesOfTheAddition(),
    rafraichir: () => void (shown() === "gitlab" ? readTheProjectsOfGitLab({ quiet: true }) : readTheRepositoriesOfTheAddition({ quiet: true })),
    choisirLeService: (service) => {
      delete stateOfTheAddition.refus;
      stateOfTheAddition.service = service;
      setTheAddition();
      loadOf(service);
    },
    basculerLeMixte: () => {
      stateOfTheAddition.mixte = stateOfTheAddition.mixte !== true;
      setTheAddition();
    },
    renoncerAuCode: () => {
      delete stateOfTheAddition.codeChoisi;
      delete stateOfTheAddition.refus;
      setTheAddition();
      loadOf(shown());
    },
  };
  hooks.gitlabConnecte = () => void readTheProjectsOfGitLab();

  function openAddition() {
    const alreadyThe = adds();
    void brigade.noterEtape?.("add-project-opened");
    enter();
    delete stateOfTheAddition.refus;
    if (first.ouverture?.echec !== undefined) delete first.ouverture;
    mark();
    setTheAddition();
    if (phone() !== undefined) return;
    accountOfJourney.lireUneFois();
    if (!alreadyThe) void readTheRepositoriesOfTheAddition();
    if (shown() === "gitlab") loadOf("gitlab");
  }

  /** @returns {"github" | "gitlab"} */
  const shown = () => (stateOfTheAddition.codeChoisi === undefined ? stateOfTheAddition.service ?? "github" : otherOf(stateOfTheAddition.service ?? "github"));
  /** @param {"github" | "gitlab"} service */
  function loadOf(service) {
    if (phone() !== undefined) return;
    if (service === "gitlab") {
      gitlabOfJourney.lireUneFois();
      if (projectsOfGitLab === undefined) void readTheProjectsOfGitLab();
    } else {
      accountOfJourney.lireUneFois();
      if (stateOfTheAddition.depots === undefined) void readTheRepositoriesOfTheAddition();
    }
  }

  function setTheAddition() {
    addition.replaceChildren(setTheScreenOfAddition(document, { ...stateOfTheAddition, gitlab: { ...stateOfGitLab(), ...(projectsOfGitLab === undefined ? {} : { depots: projectsOfGitLab }) }, ...stateOfJourney(), ...(phone() === undefined ? {} : { telephone: true }), ...(first.ouverture === undefined ? {} : { ouverture: first.ouverture }) }, actionsOfTheAddition));
  }

  /** @param {{ quiet?: boolean }} [options] */
  async function readTheRepositoriesOfTheAddition({ quiet = false } = {}) {
    const requested = ++readOfRepositoriesOfTheAddition;
    if (!quiet || stateOfTheAddition.depots === undefined || "refus" in stateOfTheAddition.depots) {
      delete stateOfTheAddition.depots;
      if (adds()) setTheAddition();
    }
    /** @type {NonNullable<import("./addition.js").StateOfTheAddition["depots"]>} */
    let readOnes;
    try {
      readOnes = (await brigade.depotsDuChef()) ?? { refus: "the app gave no answer" };
    } catch (error) {
      readOnes = { refus: error instanceof Error ? error.message : String(error) };
    }
    if (requested !== readOfRepositoriesOfTheAddition) return;
    if (quiet && "refus" in readOnes && stateOfTheAddition.depots !== undefined && !("refus" in stateOfTheAddition.depots)) return;
    stateOfTheAddition.depots = readOnes;
    if (adds()) setTheAddition();
  }

  /** @param {{ quiet?: boolean }} [options] */
  async function readTheProjectsOfGitLab({ quiet = false } = {}) {
    const requested = ++readOfGitLab;
    if (!quiet || projectsOfGitLab === undefined || "refus" in projectsOfGitLab) {
      projectsOfGitLab = undefined;
      if (adds()) setTheAddition();
    }
    /** @type {{ depots: readonly { depot: string, base: string }[] } | { refus: string }} */
    let readOnes;
    try {
      readOnes = (await brigade.depotsGitLab?.()) ?? { refus: "the app gave no answer" };
    } catch (error) {
      readOnes = { refus: error instanceof Error ? error.message : String(error) };
    }
    if (requested !== readOfGitLab) return;
    if (quiet && "refus" in readOnes && projectsOfGitLab !== undefined && !("refus" in projectsOfGitLab)) return;
    projectsOfGitLab = readOnes;
    if (adds()) setTheAddition();
  }

  /** @param {{ depot: string, base: string }} chosen */
  function chooseTheRepository(chosen) {
    delete stateOfTheAddition.refus;
    const service = stateOfTheAddition.service ?? "github";
    if (stateOfTheAddition.mixte === true && stateOfTheAddition.codeChoisi === undefined) {
      stateOfTheAddition.codeChoisi = chosen;
      setTheAddition();
      return loadOf(otherOf(service));
    }
    const code = stateOfTheAddition.codeChoisi ?? chosen;
    const tickets = stateOfTheAddition.codeChoisi === undefined ? undefined : chosen;
    delete stateOfTheAddition.codeChoisi;
    /** @type {import("./addition.js").Where | undefined} */
    const where = service === "github" && tickets === undefined ? undefined : { services: { codeHost: service, ticketStore: tickets === undefined ? service : otherOf(service) }, ...(tickets === undefined ? {} : { ticketsRepo: tickets.depot }) };
    const readOne = service === "gitlab" ? { depot: code.depot, nom: projectNameOf(code.depot) } : readTheProject("", code.depot);
    if ("refus" in readOne) {
      stateOfTheAddition.refus = readOne.refus;
      return setTheAddition();
    }
    setupsFollowed.add(readOne.nom);
    void (where === undefined ? openOfAStation("", readOne.nom, readOne.depot, code.base) : openOfAStation("", readOne.nom, readOne.depot, code.base, where)).then(() => {
      if (first.ouverture?.echec?.state === "login") return;
      if (first.ouverture?.echec !== undefined && first.ouverture.projet === readOne.nom) setupsFollowed.delete(readOne.nom);
      else followTheSetup(readOne.nom);
    });
  }

  /** @param {string} text */
  async function pasteOneRepository(text) {
    delete stateOfTheAddition.refus;
    const service = stateOfTheAddition.service ?? "github";
    const kind = isGitLabLink(text) ? "gitlab" : /github\.com/i.test(text) ? "github" : shown();
    if (stateOfTheAddition.codeChoisi !== undefined && kind !== shown()) {
      stateOfTheAddition.refus = PASTE_ON(shown());
      return setTheAddition();
    }
    if (stateOfTheAddition.codeChoisi === undefined && kind !== service) {
      stateOfTheAddition.service = kind;
      loadOf(kind);
    }
    const name = kind === "gitlab" ? gitLabProjectPastedBy(text) : repositoryPastesBy(text);
    if (name === null) {
      stateOfTheAddition.refus = kind === "gitlab" ? NOT_ONE_PROJECT : NOT_ONE_REPOSITORY;
      return setTheAddition();
    }
    const on = NAMES_OF_PROVIDERS[kind];
    /** @type {{ depot: string, base: string } | { refus: string }} */
    let resolved;
    try {
      resolved = (await (kind === "gitlab" ? brigade.lireUnProjetGitLab?.(name) : brigade.lireUnDepot(name))) ?? { refus: `${name} could not be read on ${on}: the app gave no answer.` };
    } catch (error) {
      resolved = { refus: `${name} could not be read on ${on}: ${error instanceof Error ? error.message : String(error)}.` };
    }
    if ("refus" in resolved) {
      stateOfTheAddition.refus = resolved.refus;
      return setTheAddition();
    }
    stateOfTheAddition.saisie.colle = "";
    chooseTheRepository(resolved);
  }
  globalThis.window?.addEventListener?.("focus", () => {
    if (adds() && phone() === undefined && stateOfTheAddition.depots !== undefined) void readTheRepositoriesOfTheAddition({ quiet: true });
  });
  return { openAddition, setTheAddition, readTheRepositories: readTheRepositoriesOfTheAddition, followTheSetup, chooseTheRepository, pasteOneRepository, stateOfTheAddition };
}
