// @ts-check
import { holdTheAccount } from "./addition-project/account.js";
import { CLONE_IN } from "./addition-project/addition.js";

/** @typedef {import("../bar.ts").Shown["projets"][number]} Project */

/**
 * @param {{
 *   pont: import("./bridge.d.ts").Bridge,
 *   adds: () => boolean,
 *   phone: () => unknown,
 *   setTheAddition: () => void,
 *   readTheRepositories: () => Promise<void>,
 *   setOpinion: (said: import("../removal.ts").Opinion) => void,
 *   projectOf: (name: string) => Project | undefined,
 *   open: (project: Project) => Promise<void>,
 * }} env
 */
export function holdTheOpening({ pont: brigade, adds, phone, setTheAddition, readTheRepositories: readTheRepositoriesOfTheAddition, setOpinion, projectOf, open }) {
  // L'ouverture d'un projet, depuis « Add a project » : sa copie se fait, chaque étape se dit sous la liste, puis il entre
  // dans le fichier, et son espace s'ouvre. La connexion à GitHub qui manque se fait d'un bouton, de l'accueil comme de
  // « Add a project » ; faite, une ouverture qu'elle retenait repart d'elle-même.
  /** @type {{ connexion?: import("./addition-project/connection.js").Connection, ouverture?: import("./addition-project/addition.js").Opening }} */
  const first = {};
  // Le projet ouvert, que le fichier n'a peut-être pas encore rendu : son espace s'ouvre dès qu'il y est.
  /** @type {string | undefined} */
  let firstAOpen;
  // Le compte GitHub de cet ordinateur (addition-project/account.js), que dit l'écran « Add a project » :
  // lu une fois à son ouverture, et relu au bout d'une connexion — ou d'un changement de compte, qui en est une.
  const accountOfJourney = holdTheAccount({ pont: brigade, rendre: () => setTheFirst() });
  /** @returns {import("./addition-project/account.js").StateOfAccount} */
  const stateOfJourney = () => ({ ...accountOfJourney.etat, ...(first.connexion === undefined ? {} : { connexion: first.connexion }) });
  /** @type {Pick<import("./addition-project/addition.js").ActionsOfTheAddition, "ouvrir" | "seConnecter" | "changerDeCompte" | "relireLeCompte" | "ouvrirLaPage"> & { seConnecterAClaude?: () => void }} */
  const actionsOfFirst = {
    ouvrir: (station, project, repository, base) => void openOfAStation(station, project, repository, base),
    seConnecter: () => void itselfConnectAGitHub(),
    changerDeCompte: () => void itselfConnectAGitHub(),
    relireLeCompte: () => void accountOfJourney.lire(),
    ouvrirLaPage: (url) => void brigade.ouvrirLaPage?.(url),
    seConnecterAClaude: () => void itselfConnectAClaude(),
  };
  // Reposé à chaque changement : la connexion lancée se dit sur l'accueil, et l'écran « Add a project » dit aussi le compte,
  // la connexion en route et le dépôt qui s'ouvre.
  function setTheFirst() {
    if (adds()) setTheAddition();
  }


  // de sa copie désigne.
  // `base` : la branche par défaut que GitHub a donnée du dépôt (l'écran « Add a project ») — à défaut, celle que l'origine
  // de sa copie désigne.
  /** @param {string} station @param {string} project @param {string} repository @param {string} [base] */
  async function openOfAStation(station, project, repository, base) {
    // Le clone demande Git et le GitHub CLI : l'un manque, son écran le dit, et l'ouverture repart une fois installé.
    first.ouverture = { station, projet: project, depot: repository, ...(base === undefined ? {} : { base }) };
    setTheFirst();
    /** @type {import("../first-launch.ts").Opening} */
    let issue;
    try {
      issue = (await brigade.ouvrirDUneStation?.(project, repository, ...(base === undefined ? [] : [base]))) ?? { state: "failed", project: project, repository: repository, cause: "unknown", reason: `${project} could not be opened: the app gave no answer.` };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      issue = { state: "failed", project: project, repository: repository, cause: "unknown", reason: `${project} could not be opened: the app failed while opening it.`, detail };
    }
    // Ratée, ou retenue tant que Claude Code n'est pas connecté sur cet ordinateur : rien n'a démarré.
    if (issue.state !== "open") {
      first.ouverture = { station, projet: project, depot: repository, ...(base === undefined ? {} : { base }), echec: issue };
      return setTheFirst();
    }
    delete first.ouverture;
    if ("cloned" in issue && issue.cloned) setOpinion({ titre: CLONE_IN(issue.folder), lignes: [] });
    // Ajouté, il est déjà arrivé par `surConfiguration` — sinon, son espace s'ouvre dès qu'il y arrive.
    const opened = projectOf(issue.project);
    if (opened !== undefined) return void open(opened);
    firstAOpen = issue.project;
    setTheFirst();
  }

  async function itselfConnectAGitHub() {
    first.connexion = { enRoute: true };
    setTheFirst();
    /** @type {import("../connection-github.ts").StartOfConnection} */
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

  // Le login de Claude Code, mené par l'app : connecté, l'ouverture qu'il retenait repart ; sinon sa raison reste à l'écran.
  async function itselfConnectAClaude() {
    const retainedOne = first.ouverture;
    const failure = retainedOne?.echec;
    if (retainedOne === undefined || failure?.state !== "login") return;
    /** @type {import("../../../runtime/src/shared/prerequisites.ts").ResultOfClaudeLogin} */
    let result;
    try {
      result = (await brigade.seConnecterAClaude?.()) ?? { state: "failed", reason: "The Claude Code login could not be started: the app gave no answer." };
    } catch (error) {
      result = { state: "failed", reason: "The Claude Code login could not be started: the app failed while starting it.", detail: error instanceof Error ? error.message : String(error) };
    }
    if (result.state === "logged-in") return void openOfAStation(retainedOne.station, retainedOne.projet, retainedOne.depot, retainedOne.base);
    if (result.state === "failed") retainedOne.echec = { ...failure, reason: result.reason };
    setTheFirst();
  }

  // Connecté : le compte est relu, et une ouverture que la connexion retenait repart.
  function connectedAGitHub() {
    delete first.connexion;
    accountOfJourney.apresLaConnexion();
    const retainedOne = first.ouverture?.echec?.cause === "sign-in-required" ? first.ouverture : undefined;
    if (adds()) void readTheRepositoriesOfTheAddition();
    if (retainedOne !== undefined) void openOfAStation(retainedOne.station, retainedOne.projet, retainedOne.depot, retainedOne.base);
  }

  brigade.surOuverture?.((repository, step) => {
    const { ouverture: opening } = first;
    if (opening === undefined || opening.depot !== repository || opening.echec !== undefined) return;
    opening.etape = step;
    setTheFirst();
  });
  // Le login de Claude Code fini : l'ouverture qu'il retenait repart — connecté, la cuisine démarre ; sinon, « log in » revient.
  // Sur le téléphone, la connexion à GitHub est celle de son premier écran (connection-github.js) : elle n'est pas d'ici.
  brigade.surConnexionGitHub?.((end) => {
    if (phone() !== undefined) return;
    if ("connecte" in end) return connectedAGitHub();
    first.connexion = end;
    // Une connexion qui n'a pas abouti — un changement de compte abandonné : le compte est relu, tel qu'il est resté.
    accountOfJourney.apresLaConnexion();
  });
  return {
    first,
    stateOfJourney,
    actionsOfFirst,
    accountOfJourney,
    setTheFirst,
    openOfAStation,
    // Le projet ouvert, dès que le fichier l'a rendu : il n'est rendu qu'une fois.
    /** @param {(name: string) => Project | undefined} find */
    takeTheOpened(find) {
      const expected = firstAOpen === undefined ? undefined : find(firstAOpen);
      if (expected !== undefined) firstAOpen = undefined;
      return expected;
    },
  };
}
