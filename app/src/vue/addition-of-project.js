// @ts-check
import { setTheScreenOfAddition, readTheProject } from "./addition-project/addition.js";
import { repositoryPastesBy, NOT_ONE_REPOSITORY } from "./addition-project/step-project.js";
import { gitLabProjectPastedBy, isGitLabLink, NAMES_OF_PROVIDERS, otherOf, projectNameOf } from "./addition-project/services.js";

export const NOT_ONE_PROJECT = "That is not a GitLab project: paste a link like https://gitlab.com/group/project, or group/project.";
/** @param {import("./addition-project/services.js").Provider} service */
export const PASTE_ON = (service) => `The tickets live on ${NAMES_OF_PROVIDERS[service]}: paste a ${NAMES_OF_PROVIDERS[service]} project.`;

/** @typedef {import("../bar.ts").Shown["projets"][number]} Project */

/**
 * @param {Document} document
 * @param {{
 *   pont: import("./bridge.d.ts").Bridge,
 *   screen: HTMLElement,
 *   opening: ReturnType<typeof import("./opening-of-project.js").holdTheOpening>,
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
  // Un projet qu'« Add a project » vient d'ouvrir : chaque lecture de son rail relit sa mise en place, tant qu'elle n'est pas
  // faite — sa PR de mise en place mergée, la lecture suivante le dit prêt, et la question « qui le cuit »
  // se juge. Un dépôt qui ne peut pas s'écrire n'est pas suivi.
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

  // L'écran « Add a project » (addition-project/addition.js) : il ne fait que choisir le dépôt. Ses dépôts se
  // relisent à chaque ouverture — les derniers poussés d'abord —, la recherche et le collage restent d'un passage à l'autre.
  // Un dépôt choisi s'ouvre comme un projet du premier lancement : sa copie reprise ou clonée, il entre dans la colonne de
  // gauche, et sa page s'ouvre (`ouvrirDUneStation`).
  /** @type {import("./addition-project/addition.js").StateOfTheAddition} */
  const stateOfTheAddition = { saisie: { recherche: "", colle: "" } };
  // Les projets du compte GitLab, lus seulement quand GitLab est choisi (`depotsGitLab`).
  /** @type {{ depots: readonly { depot: string, base: string }[] } | { refus: string } | undefined} */
  let projectsOfGitLab;
  let readOfRepositoriesOfTheAddition = 0;
  let readOfGitLab = 0;
  /** @type {import("./addition-project/addition.js").ActionsOfTheAddition} */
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
  // Les gestes de GitLab : la connexion aboutie relit le compte (opening-of-project.js), et ici la liste de ses projets.
  hooks.gitlabConnecte = () => void readTheProjectsOfGitLab();

  function openAddition() {
    // Reposé sur lui-même — le fichier des projets a changé pendant qu'il est montré —, il ne relit pas les dépôts.
    const alreadyThe = adds();
    void brigade.noterEtape?.("add-project-opened");
    enter();
    delete stateOfTheAddition.refus;
    // Une ouverture ratée, laissée là, ne reste pas sur un nouvel ajout ; celle qui court, si.
    if (first.ouverture?.echec !== undefined) delete first.ouverture;
    mark();
    setTheAddition();
    if (phone() !== undefined) return;
    accountOfJourney.lireUneFois();
    if (!alreadyThe) void readTheRepositoriesOfTheAddition();
    if (shown() === "gitlab") loadOf("gitlab");
  }

  // Le service dont l'écran montre les projets : celui du chef, ou — le code choisi, pour un projet mixte — l'autre.
  /** @returns {"github" | "gitlab"} */
  const shown = () => (stateOfTheAddition.codeChoisi === undefined ? stateOfTheAddition.service ?? "github" : otherOf(stateOfTheAddition.service ?? "github"));
  // Ce qu'un service demande avant sa liste : GitLab, son compte puis ses projets ; GitHub, ce que l'ouverture a déjà lu.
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

  // Les dépôts du compte, lus sur GitHub : la dernière lecture demandée l'emporte ; ratée, l'écran le dit et offre de relire.
  // `quiet` : la liste déjà montrée reste à l'écran pendant la relecture (le retour de la fenêtre, « Refresh »).
  /** @param {{ quiet?: boolean }} [options] */
  async function readTheRepositoriesOfTheAddition({ quiet = false } = {}) {
    const requested = ++readOfRepositoriesOfTheAddition;
    if (!quiet || stateOfTheAddition.depots === undefined || "refus" in stateOfTheAddition.depots) {
      delete stateOfTheAddition.depots;
      if (adds()) setTheAddition();
    }
    /** @type {NonNullable<import("./addition-project/addition.js").StateOfTheAddition["depots"]>} */
    let readOnes;
    try {
      readOnes = (await brigade.depotsDuChef()) ?? { refus: "the app gave no answer" };
    } catch (error) {
      readOnes = { refus: error instanceof Error ? error.message : String(error) };
    }
    if (requested !== readOfRepositoriesOfTheAddition) return;
    // Une relecture silencieuse ratée garde la liste déjà lue.
    if (quiet && "refus" in readOnes && stateOfTheAddition.depots !== undefined && !("refus" in stateOfTheAddition.depots)) return;
    stateOfTheAddition.depots = readOnes;
    if (adds()) setTheAddition();
  }

  // Les projets du compte GitLab, lus par `glab` : la dernière lecture demandée l'emporte ; ratée, l'écran le dit et offre de relire.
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

  // Un dépôt choisi : le projet porte son nom, en minuscules, comme au premier lancement, et sa branche d'intégration est
  // celle que le service donne. Un projet mixte, son code d'abord choisi, attend celui de ses tickets, chez l'autre.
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
    // GitHub partout : l'ouverture d'avant, telle quelle. Sinon elle dit où vivent les tickets et le code.
    /** @type {import("./addition-project/addition.js").Where | undefined} */
    const where = service === "github" && tickets === undefined ? undefined : { services: { codeHost: service, ticketStore: tickets === undefined ? service : otherOf(service) }, ...(tickets === undefined ? {} : { ticketsRepo: tickets.depot }) };
    const readOne = service === "gitlab" ? { depot: code.depot, nom: projectNameOf(code.depot) } : readTheProject("", code.depot);
    if ("refus" in readOne) {
      stateOfTheAddition.refus = readOne.refus;
      return setTheAddition();
    }
    setupsFollowed.add(readOne.nom);
    void (where === undefined ? openOfAStation("", readOne.nom, readOne.depot, code.base) : openOfAStation("", readOne.nom, readOne.depot, code.base, where)).then(() => {
      // Retenue tant que Claude Code n'est pas connecté : elle repart à la fin du login, son projet reste suivi.
      if (first.ouverture?.echec?.state === "login") return;
      if (first.ouverture?.echec !== undefined && first.ouverture.projet === readOne.nom) setupsFollowed.delete(readOne.nom);
      // Le projet était déjà lu — dans le fichier avant d'être choisi : sa lecture tenue décide sans attendre la suivante.
      else followTheSetup(readOne.nom);
    });
  }

  // Un dépôt collé — lien GitHub ou `owner/name`, public et pas au chef compris — : lu sur GitHub, puis ouvert ; ce qui
  // n'en est pas un, ou que GitHub ne rend pas, se dit sous le champ.
  /** @param {string} text */
  async function pasteOneRepository(text) {
    delete stateOfTheAddition.refus;
    // The link says its service (gitlab.com, else GitHub's); a bare `a/b` is the one the screen shows. Picking the project of the code,
    // a link of the other service switches the screen to it; picking the tickets' project, it must be of the other service.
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
  // La fenêtre reprend le focus : un dépôt créé entre-temps apparaît.
  globalThis.window?.addEventListener?.("focus", () => {
    if (adds() && phone() === undefined && stateOfTheAddition.depots !== undefined) void readTheRepositoriesOfTheAddition({ quiet: true });
  });
  return { openAddition, setTheAddition, readTheRepositories: readTheRepositoriesOfTheAddition, followTheSetup, chooseTheRepository, pasteOneRepository, stateOfTheAddition };
}
