// @ts-check
// The GitLab account of this computer, as « Add a project » says it when GitLab is the service picked: read through `compteGitLab`
// (connection-gitlab.ts), never typed. Signed out, one button, « Sign in with GitLab », which opens the gitlab.com page `glab` asks for;
// its end arrives by `surConnexionGitLab`. Nothing here runs unless the chef picks GitLab, and nothing asks for GitHub then.
// Like account.js, this module does not touch `document`: it receives what creates an element (bricks.js), and returns elements.

import { buttonAction, created, sentence } from "../bricks.js";
import { buttonOfThePage, actions } from "./connection.js";
import { lineError } from "../components/line-error/line-error.js";
import { READ_OF, RETRY, THIS_COMPUTER } from "../lexicon.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {import("../../account/connection-gitlab.ts").AccountGitLab} AccountGitLab */
/** @typedef {{ enRoute: true } | import("../../account/connection-gitlab.ts").StartOfGitLab} ConnectionOfGitLab */
/**
 * @typedef {{ compte?: AccountGitLab, connexion?: ConnectionOfGitLab }} StateOfGitLab
 * @typedef {{ seConnecter: () => void, relireLeCompte: () => void, ouvrirLaPage: (url: string) => void }} ActionsOfGitLab
 */

export const READ_OF_GITLAB = READ_OF(`the GitLab account of ${THIS_COMPUTER}`);
export const WITHOUT_GITLAB_ACCOUNT = "Sign in to GitLab to list your gitlab.com projects.";
export const SIGN_IN_GITLAB = "Sign in with GitLab";
export const SIGNING_IN_GITLAB = "signing in…";
export const ONCE = "Asked here, once, and only when GitLab is picked. A user who stays on GitLab is never asked for GitHub.";
export const ACCEPT_ON_THE_PAGE = "Accept brigade on the GitLab page that opened in your browser.";
export const REOPEN_THE_GITLAB_PAGE = "open the GitLab page again";
export const WITHOUT_GITLAB_ANSWER = "Your GitLab account could not be read: the app gave no answer.";

/** @param {Fabrique} doc @param {StateOfGitLab} state @param {ActionsOfGitLab} action @returns {any[]} */
export function setTheAccountOfGitLab(doc, state, action) {
  const { compte: account, connexion: connection } = state;
  if (account === undefined) {
    const said = created(doc, "p", READ_OF_GITLAB);
    said.className = "dit";
    said.role = "status";
    return [said];
  }
  if ("login" in account) return [];
  if ("nonConnecte" in account) {
    const inRoute = connection !== undefined && ("enRoute" in connection || "page" in connection);
    const button = buttonAction(doc, inRoute ? SIGNING_IN_GITLAB : SIGN_IN_GITLAB, action.seConnecter, { recommande: true });
    button.children[0].disabled = inRoute;
    const out = [created(doc, "p", WITHOUT_GITLAB_ACCOUNT), actions(doc, [button])];
    if (connection !== undefined && "page" in connection) {
      const page = connection.page;
      out.push(created(doc, "p", ACCEPT_ON_THE_PAGE), actions(doc, [buttonAction(doc, REOPEN_THE_GITLAB_PAGE, () => action.ouvrirLaPage(page))]));
    } else if (connection !== undefined && "refus" in connection) {
      const refusal = lineError(doc, sentence(doc, "span", connection.refus), connection.detail, { classe: "refus" });
      if (connection.nouvelEssai === true) refusal.append(buttonAction(doc, RETRY, action.seConnecter, { recommande: true }));
      out.push(refusal);
    }
    out.push(Object.assign(created(doc, "p", ONCE), { className: "dit" }));
    return out;
  }
  const link = account.lien;
  return [
    lineError(doc, sentence(doc, "span", account.refus), account.detail, { classe: "refus" }),
    actions(doc, [
      ...(link === undefined ? [] : [buttonAction(doc, buttonOfThePage(link), () => action.ouvrirLaPage(link), { recommande: true })]),
      buttonAction(doc, "read again", action.relireLeCompte, { recommande: link === undefined }),
    ]),
  ];
}

// The account read, kept for the screen: one reading at a time — the last one asked wins — and `rendre` at each change.
/**
 * @param {{ pont: { compteGitLab?(): Promise<AccountGitLab> }, rendre: () => void }} options
 * @returns {{ etat: StateOfGitLab, lire: () => Promise<void>, lireUneFois: () => void }}
 */
export function holdTheGitLab({ pont: bridge, rendre: render }) {
  /** @type {StateOfGitLab} */
  const state = {};
  let reading = 0;
  async function read() {
    const requested = ++reading;
    delete state.compte;
    render();
    /** @type {AccountGitLab} */
    let readOne;
    try {
      readOne = (await bridge.compteGitLab?.()) ?? { refus: WITHOUT_GITLAB_ANSWER };
    } catch (error) {
      readOne = { refus: WITHOUT_GITLAB_ANSWER, detail: error instanceof Error ? error.message : String(error) };
    }
    if (requested !== reading) return;
    state.compte = readOne;
    render();
  }
  return { etat: state, lire: read, lireUneFois: () => void (reading === 0 && void read()) };
}
