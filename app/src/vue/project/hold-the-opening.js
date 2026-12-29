// @ts-check
import { holdTheAccount } from "../add-project/account.js";
import { holdTheGitLab } from "../add-project/gitlab.js";
import { CLONE_IN } from "../add-project/addition.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @param {{
 *   pont: import("../bridge.d.ts").Bridge,
 *   adds: () => boolean,
 *   phone: () => unknown,
 *   setTheAddition: () => void,
 *   readTheRepositories: () => Promise<void>,
 *   setOpinion: (said: import("../../removal.ts").Opinion) => void,
 *   projectOf: (name: string) => Project | undefined,
 *   open: (project: Project) => Promise<void>,
 * }} env
 */
export function holdTheOpening({ pont: brigade, adds, phone, setTheAddition, readTheRepositories: readTheRepositoriesOfTheAddition, setOpinion, projectOf, open }) {
  /** @type {{ connexion?: import("../add-project/connection.js").Connection, connexionGitLab?: import("../add-project/gitlab.js").ConnectionOfGitLab, ouverture?: import("../add-project/addition.js").Opening }} */
  const first = {};
  /** @type {{ gitlabConnecte: () => void }} */
  const hooks = { gitlabConnecte: () => undefined };
  /** @type {string | undefined} */
  let firstAOpen;
  const accountOfJourney = holdTheAccount({ pont: brigade, rendre: () => setTheFirst() });
  /** @returns {import("../add-project/account.js").StateOfAccount} */
  const stateOfJourney = () => ({ ...accountOfJourney.etat, ...(first.connexion === undefined ? {} : { connexion: first.connexion }) });
  const gitlabOfJourney = holdTheGitLab({ pont: brigade, rendre: () => setTheFirst() });
  /** @returns {import("../add-project/gitlab.js").StateOfGitLab} */
  const stateOfGitLab = () => ({ ...gitlabOfJourney.etat, ...(first.connexionGitLab === undefined ? {} : { connexion: first.connexionGitLab }) });
  /** @type {Pick<import("../add-project/addition.js").ActionsOfTheAddition, "ouvrir" | "seConnecter" | "changerDeCompte" | "relireLeCompte" | "ouvrirLaPage" | "seConnecterAGitLab" | "relireLeCompteGitLab"> & { seConnecterAClaude?: () => void }} */
  const actionsOfFirst = {
    ouvrir: (station, project, repository, base, where) => void openOfAStation(station, project, repository, base, where),
    seConnecterAGitLab: () => void itselfConnectAGitLab(),
    relireLeCompteGitLab: () => void gitlabOfJourney.lire(),
    seConnecter: () => void itselfConnectAGitHub(),
    changerDeCompte: () => void itselfConnectAGitHub(),
    relireLeCompte: () => void accountOfJourney.lire(),
    ouvrirLaPage: (url) => void brigade.ouvrirLaPage?.(url),
    seConnecterAClaude: () => void itselfConnectAClaude(),
  };
  function setTheFirst() {
    if (adds()) setTheAddition();
  }

  /** @param {string} station @param {string} project @param {string} repository @param {string} [base] @param {import("../add-project/addition.js").Where} [where] */
  async function openOfAStation(station, project, repository, base, where) {
    first.ouverture = { station, projet: project, depot: repository, ...(base === undefined ? {} : { base }), ...(where === undefined ? {} : { ou: where }) };
    setTheFirst();
    /** @type {import("../../first-launch.ts").Opening} */
    let issue;
    try {
      issue = (await (where !== undefined ? brigade.ouvrirDUneStation?.(project, repository, base, where) : base === undefined ? brigade.ouvrirDUneStation?.(project, repository) : brigade.ouvrirDUneStation?.(project, repository, base))) ?? { state: "failed", project: project, repository: repository, cause: "unknown", reason: `${project} could not be opened: the app gave no answer.` };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      issue = { state: "failed", project: project, repository: repository, cause: "unknown", reason: `${project} could not be opened: the app failed while opening it.`, detail };
    }
    if (issue.state !== "open") {
      first.ouverture = { station, projet: project, depot: repository, ...(base === undefined ? {} : { base }), ...(where === undefined ? {} : { ou: where }), echec: issue };
      return setTheFirst();
    }
    delete first.ouverture;
    if ("cloned" in issue && issue.cloned) setOpinion({ titre: CLONE_IN(issue.folder), lignes: [] });
    const opened = projectOf(issue.project);
    if (opened !== undefined) return void open(opened);
    firstAOpen = issue.project;
    setTheFirst();
  }

  async function itselfConnectAGitHub() {
    first.connexion = { enRoute: true };
    setTheFirst();
    /** @type {import("../../account/connection-github.ts").StartOfConnection} */
    let start;
    try {
      start = (await brigade.seConnecterAGitHub?.()) ?? { refus: "GitHub sign-in could not be started: the app gave no answer." };
    } catch (error) {
      start = { refus: "GitHub sign-in could not be started: the app failed while starting it.", detail: error instanceof Error ? error.message : String(error) };
    }
    if ("connecte" in start) return connectedAGitHub();
    first.connexion = start;
    setTheFirst();
  }

  async function itselfConnectAClaude() {
    const retainedOne = first.ouverture;
    const failure = retainedOne?.echec;
    if (retainedOne === undefined || failure?.state !== "login") return;
    /** @type {import("../bridge.d.ts").ResultOfClaudeLogin} */
    let result;
    try {
      result = (await brigade.seConnecterAClaude?.()) ?? { state: "failed", reason: "The Claude Code login could not be started: the app gave no answer." };
    } catch (error) {
      result = { state: "failed", reason: "The Claude Code login could not be started: the app failed while starting it.", detail: error instanceof Error ? error.message : String(error) };
    }
    if (result.state === "logged-in") return void openOfAStation(retainedOne.station, retainedOne.projet, retainedOne.depot, retainedOne.base, retainedOne.ou);
    if (result.state === "failed") retainedOne.echec = { ...failure, reason: result.reason };
    setTheFirst();
  }

  function connectedAGitHub() {
    delete first.connexion;
    accountOfJourney.apresLaConnexion();
    const retainedOne = first.ouverture?.echec?.cause === "sign-in-required" ? first.ouverture : undefined;
    if (adds()) void readTheRepositoriesOfTheAddition();
    if (retainedOne !== undefined) void openOfAStation(retainedOne.station, retainedOne.projet, retainedOne.depot, retainedOne.base, retainedOne.ou);
  }

  async function itselfConnectAGitLab() {
    first.connexionGitLab = { enRoute: true };
    setTheFirst();
    /** @type {import("../../account/connection-gitlab.ts").StartOfGitLab} */
    let start;
    try {
      start = (await brigade.seConnecterAGitLab?.()) ?? { refus: "GitLab sign-in could not be started: the app gave no answer." };
    } catch (error) {
      start = { refus: "GitLab sign-in could not be started: the app failed while starting it.", detail: error instanceof Error ? error.message : String(error) };
    }
    if ("connecte" in start) return connectedAGitLab();
    first.connexionGitLab = start;
    setTheFirst();
  }

  function connectedAGitLab() {
    delete first.connexionGitLab;
    void gitlabOfJourney.lire();
    const retainedOne = first.ouverture?.echec?.cause === "sign-in-required" ? first.ouverture : undefined;
    if (adds()) hooks.gitlabConnecte();
    if (retainedOne !== undefined) void openOfAStation(retainedOne.station, retainedOne.projet, retainedOne.depot, retainedOne.base, retainedOne.ou);
  }

  brigade.surOuverture?.((repository, step) => {
    const { ouverture: opening } = first;
    if (opening === undefined || opening.depot !== repository || opening.echec !== undefined) return;
    opening.etape = step;
    setTheFirst();
  });
  brigade.surConnexionGitHub?.((end) => {
    if (phone() !== undefined) return;
    if ("connecte" in end) return connectedAGitHub();
    first.connexion = end;
    accountOfJourney.apresLaConnexion();
  });
  brigade.surConnexionGitLab?.((end) => {
    if (phone() !== undefined) return;
    if ("connecte" in end) return connectedAGitLab();
    first.connexionGitLab = end;
    void gitlabOfJourney.lire();
  });
  return {
    first,
    hooks,
    gitlabOfJourney,
    stateOfGitLab,
    stateOfJourney,
    actionsOfFirst,
    accountOfJourney,
    openOfAStation,
    /** @param {(name: string) => Project | undefined} find */
    takeTheOpened(find) {
      const expected = firstAOpen === undefined ? undefined : find(firstAOpen);
      if (expected !== undefined) firstAOpen = undefined;
      return expected;
    },
  };
}
