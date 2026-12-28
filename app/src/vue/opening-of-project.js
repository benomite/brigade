// @ts-check
import { holdTheAccount } from "./addition-project/account.js";
import { holdTheGitLab } from "./addition-project/gitlab.js";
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
  /** @type {{ connexion?: import("./addition-project/connection.js").Connection, connexionGitLab?: import("./addition-project/gitlab.js").ConnectionOfGitLab, ouverture?: import("./addition-project/addition.js").Opening }} */
  const first = {};
  // Ce que l'écran d'ajout fait quand la connexion à GitLab aboutit : relire les projets du compte (addition-of-project.js).
  /** @type {{ gitlabConnecte: () => void }} */
  const hooks = { gitlabConnecte: () => undefined };
  // Le projet ouvert, que le fichier n'a peut-être pas encore rendu : son espace s'ouvre dès qu'il y est.
  /** @type {string | undefined} */
  let firstAOpen;
  // Le compte GitHub de cet ordinateur (addition-project/account.js), que dit l'écran « Add a project » :
  // lu une fois à son ouverture, et relu au bout d'une connexion — ou d'un changement de compte, qui en est une.
  const accountOfJourney = holdTheAccount({ pont: brigade, rendre: () => setTheFirst() });
  /** @returns {import("./addition-project/account.js").StateOfAccount} */
  const stateOfJourney = () => ({ ...accountOfJourney.etat, ...(first.connexion === undefined ? {} : { connexion: first.connexion }) });
  // Le compte GitLab de cet ordinateur, lu seulement quand GitLab est choisi (addition-project/gitlab.js).
  const gitlabOfJourney = holdTheGitLab({ pont: brigade, rendre: () => setTheFirst() });
  /** @returns {import("./addition-project/gitlab.js").StateOfGitLab} */
  const stateOfGitLab = () => ({ ...gitlabOfJourney.etat, ...(first.connexionGitLab === undefined ? {} : { connexion: first.connexionGitLab }) });
  /** @type {Pick<import("./addition-project/addition.js").ActionsOfTheAddition, "ouvrir" | "seConnecter" | "changerDeCompte" | "relireLeCompte" | "ouvrirLaPage" | "seConnecterAGitLab" | "relireLeCompteGitLab"> & { seConnecterAClaude?: () => void }} */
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
  // Reposé à chaque changement : la connexion lancée se dit sur l'accueil, et l'écran « Add a project » dit aussi le compte,
  // la connexion en route et le dépôt qui s'ouvre.
  function setTheFirst() {
    if (adds()) setTheAddition();
  }

  // de sa copie désigne.
  // `base` : la branche par défaut que GitHub a donnée du dépôt (l'écran « Add a project ») — à défaut, celle que l'origine
  // de sa copie désigne.
  // `where` : les services choisis (GitHub partout quand il manque) et le projet des tickets s'il est ailleurs.
  /** @param {string} station @param {string} project @param {string} repository @param {string} [base] @param {import("./addition-project/addition.js").Where} [where] */
  async function openOfAStation(station, project, repository, base, where) {
    // Le clone demande Git et le GitHub CLI : l'un manque, son écran le dit, et l'ouverture repart une fois installé.
    first.ouverture = { station, projet: project, depot: repository, ...(base === undefined ? {} : { base }), ...(where === undefined ? {} : { ou: where }) };
    setTheFirst();
    /** @type {import("../first-launch.ts").Opening} */
    let issue;
    try {
      issue = (await (where !== undefined ? brigade.ouvrirDUneStation?.(project, repository, base, where) : base === undefined ? brigade.ouvrirDUneStation?.(project, repository) : brigade.ouvrirDUneStation?.(project, repository, base))) ?? { state: "failed", project: project, repository: repository, cause: "unknown", reason: `${project} could not be opened: the app gave no answer.` };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      issue = { state: "failed", project: project, repository: repository, cause: "unknown", reason: `${project} could not be opened: the app failed while opening it.`, detail };
    }
    // Ratée, ou retenue tant que Claude Code n'est pas connecté sur cet ordinateur : rien n'a démarré.
    if (issue.state !== "open") {
      first.ouverture = { station, projet: project, depot: repository, ...(base === undefined ? {} : { base }), ...(where === undefined ? {} : { ou: where }), echec: issue };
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
    /** @type {import("../account/connection-github.ts").StartOfConnection} */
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
    /** @type {import("./bridge.d.ts").ResultOfClaudeLogin} */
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

  // Connecté : le compte est relu, et une ouverture que la connexion retenait repart.
  function connectedAGitHub() {
    delete first.connexion;
    accountOfJourney.apresLaConnexion();
    const retainedOne = first.ouverture?.echec?.cause === "sign-in-required" ? first.ouverture : undefined;
    if (adds()) void readTheRepositoriesOfTheAddition();
    if (retainedOne !== undefined) void openOfAStation(retainedOne.station, retainedOne.projet, retainedOne.depot, retainedOne.base, retainedOne.ou);
  }

  // La connexion à GitLab (gitlab.com), d'un bouton : `glab` ouvre sa page, la fin arrive par `surConnexionGitLab`.
  async function itselfConnectAGitLab() {
    first.connexionGitLab = { enRoute: true };
    setTheFirst();
    /** @type {import("../account/connection-gitlab.ts").StartOfGitLab} */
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

  // Connecté à GitLab : le compte est relu, la liste de ses projets aussi, et une ouverture que la connexion retenait repart.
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
  // Le login de Claude Code fini : l'ouverture qu'il retenait repart — connecté, la cuisine démarre ; sinon, « log in » revient.
  // Sur le téléphone, la connexion à GitHub est celle de son premier écran (connection-github/connection-github.js) : elle n'est pas d'ici.
  brigade.surConnexionGitHub?.((end) => {
    if (phone() !== undefined) return;
    if ("connecte" in end) return connectedAGitHub();
    first.connexion = end;
    // Une connexion qui n'a pas abouti — un changement de compte abandonné : le compte est relu, tel qu'il est resté.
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
    // Le projet ouvert, dès que le fichier l'a rendu : il n'est rendu qu'une fois.
    /** @param {(name: string) => Project | undefined} find */
    takeTheOpened(find) {
      const expected = firstAOpen === undefined ? undefined : find(firstAOpen);
      if (expected !== undefined) firstAOpen = undefined;
      return expected;
    },
  };
}
