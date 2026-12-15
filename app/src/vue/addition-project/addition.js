// @ts-check
// L'écran « Add a project » : il ne fait que choisir le dépôt. La liste des dépôts du compte GitHub de cet ordinateur —
// les siens et ceux de ses organisations, les plus récemment poussés d'abord (`depotsDuChef`, projects/github.ts) —, un
// champ qui la filtre, et de quoi coller le lien ou le `owner/name` d'un dépôt public qui n'est pas à lui. Un clic sur
// l'un l'ouvre — sa copie reprise ou clonée par le runtime, le projet ajouté à la colonne de gauche (first-launch.ts)
// —, et la vue passe à sa page. Ni dossier, ni branche : celle d'intégration est la branche par défaut que GitHub donne
// du dépôt. Ce module ne touche pas `document` : il reçoit de quoi créer un élément (bricks.js), et rend des éléments.

import { buttonAction, created, sentence } from "../bricks.js";
import { lineError } from "../components/line-error/line-error.js";
import { ADD_ONE_PROJECT, READ_OF, NOT_REACHED, RETRY } from "../lexicon.js";
import { setTheAccount, ITSELF_CONNECT } from "./account.js";
import { actions, buttonOfThePage, connectionSaid } from "./connection.js";
import { filter } from "./step-project.js";
import { setTheAccountOfGitLab, SIGN_IN_GITLAB, SIGNING_IN_GITLAB } from "./gitlab.js";
import { NAMES_OF_PROVIDERS, otherOf } from "../../projects/services.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {import("../../first-launch.ts").Opening} Opened */
/** @typedef {import("../../first-launch.ts").Progress} Progress */
/** @typedef {import("../../projects/services.js").Provider} Provider */
/** @typedef {import("../../projects/services.js").Services} Services */
/** @typedef {{ services: Services, ticketsRepo?: string }} Where */
/** @typedef {{ station: string, projet: string, depot: string, base?: string, ou?: Where, etape?: Progress, echec?: Extract<Opened, { state: "failed" | "login" }> }} Opening */
/** @typedef {{ depot: string, base: string }} Repository */
/**
 * Ce que l'écran tient. `compte` : le compte GitHub de cet ordinateur — absent, sa lecture est en route ; `connexion` :
 * la connexion à GitHub lancée. `depots` : ceux du compte — absents, leur lecture est en route ; `{ refus }`, elle a
 * échoué. `saisie` : la recherche et le collage, gardés d'un affichage à l'autre. `refus` : ce qu'un collage a rendu.
 * `ouverture` : le dépôt choisi, que la copie ouvre — l'étape où elle en est, puis, ratée, ce que le runtime en dit.
 * `service` : celui des deux, GitHub ou GitLab, que le chef a choisi — GitHub par défaut — ; `mixte` : il a demandé que les tickets vivent
 * chez l'autre, et `codeChoisi` le projet de son code, choisi, qui attend celui des tickets ; `gitlab` : le compte GitLab de cet
 * ordinateur et ses projets, lus seulement quand GitLab est choisi.
 * `telephone` : l'app Android, qui n'ajoute aucun projet — elle lit ceux d'un ordinateur sur GitHub.
 * @typedef {{
 *   telephone?: boolean,
 *   compte?: import("../../account/connection-github.ts").AccountGitHub,
 *   connexion?: import("./connection.js").Connection,
 *   depots?: { depots: readonly Repository[] } | { refus: string },
 *   service?: Provider,
 *   mixte?: boolean,
 *   codeChoisi?: Repository,
 *   gitlab?: import("./gitlab.js").StateOfGitLab & { depots?: { depots: readonly Repository[] } | { refus: string } },
 *   saisie: { recherche: string, colle: string },
 *   refus?: string,
 *   ouverture?: Opening,
 * }} StateOfTheAddition
 */
/**
 * Les gestes de l'écran. `choisir` : ouvrir ce dépôt ; `coller` : lire ce qui a été collé, puis l'ouvrir ; `relire` :
 * relire les dépôts ; `ouvrir` : rouvrir le dépôt dont l'ouverture a raté. Puis ceux de la connexion à GitHub.
 * @typedef {{
 *   choisir: (repository: Repository) => void,
 *   coller: (text: string) => void,
 *   relire: () => void,
 *   rafraichir?: () => void,
 *   ouvrir: (station: string, project: string, repository: string, base?: string, where?: Where) => void,
 *   seConnecter: () => void,
 *   changerDeCompte: () => void,
 *   relireLeCompte: () => void,
 *   ouvrirLaPage: (url: string) => void,
 *   choisirLeService: (service: Provider) => void,
 *   basculerLeMixte: () => void,
 *   renoncerAuCode: () => void,
 *   seConnecterAGitLab: () => void,
 *   relireLeCompteGitLab: () => void,
 * }} ActionsOfTheAddition
 */

/** @typedef {import("./connection.js").Connection} Connection */
export const OPENING_OF = (/** @type {string} */ project) => `Opening ${project}…`;
export const ITSELF_CONNECT_A_CLAUDE = "log in";
export const PROJECT_MISSING = "Type the project to work on: its GitHub repository, `owner/repo`.";
export const ACCOUNT_MISSING = "Connect to GitHub above, or type the project as `owner/repo`: a name alone does not say whose it is.";
export const PROJECT_UNREADABLE = "This is not a GitHub repository, `owner/repo`.";

export const TITLE = ADD_ONE_PROJECT;
export const EXPECTED = "Pick the repository of your project.";
export const WITHOUT_ACCOUNT = "Connect to GitHub to pick one of your repositories.";
export const READING = READ_OF("your repositories on GitHub");
export const READING_GITLAB = READ_OF("your projects on GitLab");
export const UNREADABLE = NOT_REACHED("your repositories");
export const REREAD = "read again";
export const SEARCH = "search your repositories";
export const NO = "No repository matches.";
export const NO_REPOSITORY = "Your GitHub account has no repository yet. Create one on GitHub, then come back here: it shows up on its own. Meanwhile, the demo is there to try Brigade.";
export const CREATE_ON_GITHUB = "create a repository on GitHub";
export const NEW_REPOSITORY_PAGE = "https://github.com/new";
export const REFRESH = "Refresh";
export const PASTE = "or paste a repository link: GitHub or gitlab.com";
export const SERVICE_SWITCH = "Where the project lives";
export const MIX = "tickets on the other service…";
export const MIX_OFF = "tickets with the code";
export const GO_BACK = "back";
/** @param {Provider} service */
export const TICKETS_WHERE = (service) => `Where are the tickets? Pick the project on ${NAMES_OF_PROVIDERS[service]}.`;
/** @param {string} code @param {Provider} service */
export const CODE_ON = (code, service) => `The code: ${code}, on ${NAMES_OF_PROVIDERS[service]}.`;
export const ADD = "add";
export const SINCE_ONE_COMPUTER = "A project is added from a computer, and this phone reads it from GitHub.";
// La ligne qui dit où le dépôt choisi vient d'être cloné : dans le dossier que l'app gère,
// `~/Brigade/<name>` — le dossier du compte écrit `~`, sous macOS, Linux ou Windows.
const HOME = /^(?:\/home|\/Users)\/[^/]+(?=\/|$)|^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/i;
/** @param {string} folder */
export const CLONE_IN = (folder) => `Cloned into ${folder.replace(HOME, "~")}`;

/** @param {Fabrique} doc @param {StateOfTheAddition} state @param {ActionsOfTheAddition} action */
export function setTheScreenOfAddition(doc, state, action) {
  const root = created(doc, "section");
  root.className = "ajout-d-un-projet carte";
  root.ariaLabel = TITLE;
  const title = created(doc, "h2", TITLE);
  root.append(title);
  const { saisie: input, ouverture: opening } = state;
  if (state.telephone === true) {
    root.append(created(doc, "p", SINCE_ONE_COMPUTER));
    return root;
  }
  // Le service du projet : GitHub par défaut, GitLab si le chef le dit. Le projet de son code choisi, le mixte demande celui de ses tickets, chez l'autre.
  const service = state.service ?? "github";
  const picking = state.codeChoisi === undefined ? service : otherOf(service);
  const gitlab = state.gitlab ?? {};
  const account = picking === "gitlab" ? gitlab.compte : state.compte;
  const repositories = picking === "gitlab" ? gitlab.depots : state.depots;
  const busy = opening !== undefined && opening.echec === undefined;
  if (state.codeChoisi === undefined) {
    const switching = actions(
      doc,
      (/** @type {Provider[]} */ (["github", "gitlab"])).map((provider) => {
        const one = buttonAction(doc, NAMES_OF_PROVIDERS[provider], () => action.choisirLeService(provider), { sorte: provider === service ? "recommande" : "secondaire" });
        one.children[0].ariaPressed = String(provider === service);
        one.children[0].disabled = busy;
        return one;
      }),
    );
    switching.className = "gestes";
    switching.role = "group";
    switching.ariaLabel = SERVICE_SWITCH;
    root.append(switching);
  } else {
    root.append(Object.assign(created(doc, "p", CODE_ON(state.codeChoisi.depot, service)), { className: "dit" }), created(doc, "p", TICKETS_WHERE(picking)), actions(doc, [buttonAction(doc, GO_BACK, action.renoncerAuCode, { sorte: "discret" })]));
  }
  // GitLab : son compte, jamais celui de GitHub — rien n'est demandé à GitHub tant que ni les tickets ni le code n'y sont.
  if (picking === "gitlab" && (account === undefined || !("login" in account))) {
    root.append(...setTheAccountOfGitLab(doc, gitlab, { seConnecter: action.seConnecterAGitLab, relireLeCompte: action.relireLeCompteGitLab, ouvrirLaPage: action.ouvrirLaPage }));
    return root;
  }
  // Le compte d'abord : sa lecture en route, la connexion qui manque, ou pourquoi il ne se lit pas.
  if (picking === "github" && (account === undefined || !("login" in account))) {
    if (account !== undefined && "nonConnecte" in account) root.append(created(doc, "p", WITHOUT_ACCOUNT));
    root.append(...setTheAccount(doc, state, action));
    return root;
  }
  const inProgress = busy;
  const expected = created(doc, "p", EXPECTED);
  expected.className = "attendu";
  root.append(expected);

  if (repositories === undefined) {
    const said = created(doc, "p", picking === "gitlab" ? READING_GITLAB : READING);
    said.className = "dit";
    said.role = "status";
    root.append(said);
  } else if ("refus" in repositories) {
    root.append(lineError(doc, UNREADABLE, repositories.refus, { classe: "refus" }), actions(doc, [buttonAction(doc, REREAD, action.relire)]));
  } else {
    const search = created(doc, "input");
    search.type = "search";
    search.className = "recherche";
    search.ariaLabel = SEARCH;
    search.placeholder = SEARCH;
    search.value = input.recherche;
    const list = created(doc, "ul");
    list.className = "depots";
    const none = repositories.depots.length === 0;
    const setList = () => {
      const seenOnes = filter(repositories.depots, input.recherche);
      list.replaceChildren(
        ...(none
          ? [Object.assign(created(doc, "li", NO_REPOSITORY), { className: "aucun" })]
          : seenOnes.length === 0
          ? [Object.assign(created(doc, "li", NO), { className: "aucun" })]
          : seenOnes.map((repository) => {
              const line = created(doc, "li");
              line.className = "depot";
              line.dataset.depot = repository.depot;
              const choice = buttonAction(doc, repository.depot, () => action.choisir(repository));
              choice.children[0].disabled = inProgress;
              if (opening?.depot === repository.depot) choice.children[0].ariaPressed = "true";
              line.append(choice);
              return line;
            })),
      );
    };
    search.addEventListener("input", () => {
      input.recherche = search.value ?? "";
      setList();
    });
    setList();
    const refresh = buttonAction(doc, REFRESH, () => (action.rafraichir ?? action.relire)());
    root.append(...(none ? [] : [search]), list);
    if (none) root.append(actions(doc, [buttonAction(doc, CREATE_ON_GITHUB, () => action.ouvrirLaPage(NEW_REPOSITORY_PAGE), { recommande: true }), refresh]));
    else root.append(actions(doc, [refresh]));
  }

  const pastes = created(doc, "input");
  pastes.type = "text";
  pastes.className = "colle";
  pastes.ariaLabel = PASTE;
  pastes.placeholder = PASTE;
  pastes.value = input.colle;
  pastes.autocomplete = "off";
  pastes.spellcheck = false;
  pastes.addEventListener("input", () => void (input.colle = pastes.value ?? ""));
  const paste = () => {
    if (!inProgress) action.coller(input.colle);
  };
  pastes.addEventListener("keydown", (/** @type {{ key: string }} */ event) => {
    if (event.key === "Enter") paste();
  });
  const add = buttonAction(doc, ADD, paste);
  add.children[0].disabled = inProgress;
  const lineOfPaste = created(doc, "p");
  lineOfPaste.className = "coller";
  lineOfPaste.append(pastes, add);
  root.append(lineOfPaste);
  if (state.codeChoisi === undefined) {
    const mix = buttonAction(doc, state.mixte === true ? MIX_OFF : MIX, action.basculerLeMixte, { sorte: "discret" });
    mix.children[0].ariaPressed = String(state.mixte === true);
    mix.children[0].disabled = inProgress;
    root.append(mix);
  }
  if (state.refus !== undefined) root.append(lineError(doc, sentence(doc, "span", state.refus), undefined, { classe: "refus", alerte: true }));
  if (opening !== undefined && opening.station === "") root.append(...openingSaid(doc, opening, { ...(state.connexion === undefined ? {} : { connexion: state.connexion }), ...(state.gitlab === undefined ? {} : { gitlab: state.gitlab }) }, action));
  return root;
}

// Ce que le chef a tapé, lu : un dépôt `owner/repo` — ou un nom seul, complété par le compte connecté —, sinon pourquoi
// rien ne s'ouvre. Rien n'est deviné : l'adresse de GitHub se reconnaît, le reste se refuse. Le nom du projet est celui du
// dépôt, en minuscules : l'écran « Add a project » (addition-project/addition.js) le nomme de même.
/** @param {string} account @param {string} project @returns {{ depot: string, nom: string } | { refus: string }} */
export function readTheProject(account, project) {
  const said = project.trim();
  const who = account.trim();
  if (said === "") return { refus: PROJECT_MISSING };
  const withoutAddress = said.replace(/^https?:\/\/github\.com\//, "").replace(/\/+$/, "").replace(/\.git$/, "");
  const complete = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(withoutAddress) ? withoutAddress : /^[A-Za-z0-9_.-]+$/.test(withoutAddress) && who !== "" ? `${who}/${withoutAddress}` : undefined;
  if (complete === undefined) return { refus: /^[A-Za-z0-9_.-]+$/.test(withoutAddress) ? ACCOUNT_MISSING : PROJECT_UNREADABLE };
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/.test(complete)) return { refus: PROJECT_UNREADABLE };
  const name = (complete.split("/")[1] ?? "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return name === "" ? { refus: PROJECT_UNREADABLE } : { depot: complete, nom: name };
}

// A clone that GitLab refused for want of a sign-in: the same button as the project list's, and what the sign-in said when it failed.
/** @param {Fabrique} doc @param {import("./gitlab.js").StateOfGitLab["connexion"]} connection @param {{ seConnecterAGitLab?: () => void }} action */
function signInToGitLabSaid(doc, connection, action) {
  const inRoute = connection !== undefined && ("enRoute" in connection || "page" in connection);
  const button = buttonAction(doc, inRoute ? SIGNING_IN_GITLAB : SIGN_IN_GITLAB, () => action.seConnecterAGitLab?.(), { recommande: true });
  button.children[0].disabled = inRoute;
  return [actions(doc, [button]), ...(connection !== undefined && "refus" in connection ? [lineError(doc, sentence(doc, "span", connection.refus), connection.detail, { classe: "refus" })] : [])];
}
// Où en est le projet qu'un clic ouvre — sa copie en cours, ou ce qui l'a empêchée, avec ses gestes. Sous sa station,
// le formulaire (station vide) ou la liste de « Add a project ».
/**
 * @param {Fabrique} doc @param {Opening} opening @param {{ connexion?: Connection, gitlab?: import("./gitlab.js").StateOfGitLab }} state
 * @param {{ ouvrir: (station: string, project: string, repository: string, base?: string, where?: Where) => void, seConnecter: () => void, seConnecterAGitLab?: () => void, seConnecterAClaude?: () => void, ouvrirLaPage: (url: string) => void }} action
 */
export function openingSaid(doc, opening, state, action) {
  if (opening.echec === undefined) {
    const said = created(doc, "p", opening.etape?.sentence ?? OPENING_OF(opening.projet));
    said.className = "ouverture";
    said.role = "status";
    return [said];
  }
  const { echec: failure } = opening;
  const retry = buttonAction(doc, RETRY, () => action.ouvrir(opening.station, opening.projet, opening.depot, opening.base, opening.ou));
  // Claude Code pas connecté : rien n'a commencé. « log in » lance son login ; la copie repart quand il finit.
  if (failure.state === "login") {
    return [
      lineError(doc, sentence(doc, "span", failure.reason), undefined, { classe: "refus" }),
      actions(doc, [...(action.seConnecterAClaude === undefined ? [] : [buttonAction(doc, ITSELF_CONNECT_A_CLAUDE, () => action.seConnecterAClaude?.(), { recommande: true })]), retry]),
    ];
  }
  const refusal = lineError(doc, sentence(doc, "span", failure.reason), failure.detail, { classe: "refus" });
  const link = "link" in failure ? failure.link : undefined;
  return [
    refusal,
    // Le bouton de la connexion, dit des mots du compte : un même geste, un même nom sur l'écran.
    ...("action" in failure && failure.action?.id === "gitlab-sign-in" ? signInToGitLabSaid(doc, state.gitlab?.connexion, action) : "action" in failure && failure.action !== undefined ? connectionSaid(doc, state.connexion, ITSELF_CONNECT, action) : []),
    actions(doc, [
      ...(link === undefined ? [] : [buttonAction(doc, buttonOfThePage(link), () => action.ouvrirLaPage(link), { recommande: !("action" in failure && failure.action !== undefined) })]),
      retry,
    ]),
  ];
}
