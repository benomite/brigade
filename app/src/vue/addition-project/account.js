// @ts-check

import { buttonAction } from "../components/action-button/action-button.js";
import { created } from "../components/element/element.js";
import { sentence } from "../components/sentence/sentence.js";
import { buttonOfThePage, connectionSaid, actions } from "./connection.js";
import { lineError } from "../components/line-error/line-error.js";
import { READ_OF, THIS_COMPUTER } from "../lexicon/lexicon.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../account/connection-github.ts").AccountGitHub} AccountGitHub */
/** @typedef {{ compte?: AccountGitHub, connexion?: import("./connection.js").Connection }} StateOfAccount */
/**
 * @typedef {{
 *   seConnecter: () => void,
 *   changerDeCompte: () => void,
 *   relireLeCompte: () => void,
 *   ouvrirLaPage: (url: string) => void,
 * }} ActionsOfAccount
 */

export const READ_OF_ACCOUNT = READ_OF(`the GitHub account of ${THIS_COMPUTER}`);
export const ITSELF_CONNECT = "connect to GitHub";
export const CHANGE_OF_ACCOUNT = "switch GitHub account";
export const CHANGE_OF_ACCOUNT_HOVER = "sign in with another GitHub account on the page that opens: brigade then reads it again";
export const STATE_CONNECTED = "connected";
export const REREAD_THE_ACCOUNT = "read again";
export const WITHOUT_ANSWER = "Your GitHub account could not be read: the app gave no answer.";
/** @param {string} login */
export const connectedAs = (login) => `Connected to GitHub as ${login}.`;

/** @param {Fabrique} doc @param {StateOfAccount} state @param {ActionsOfAccount} action @returns {any[]} */
export function setTheAccount(doc, state, action) {
  const { compte: account, connexion: connection } = state;
  if (account === undefined) {
    const said = created(doc, "p", READ_OF_ACCOUNT);
    said.className = "dit";
    said.role = "status";
    return [said];
  }
  if ("login" in account) {
    const state = created(doc, "span", STATE_CONNECTED);
    state.className = "etat-connecte";
    const said = created(doc, "p");
    said.className = "compte-connecte";
    const [before = "", after = ""] = connectedAs(account.login).split(account.login);
    const login = created(doc, "strong", account.login);
    login.className = "mono";
    said.append(before, login, after);
    const [change, ...suite] = connectionSaid(doc, connection, CHANGE_OF_ACCOUNT, { seConnecter: action.changerDeCompte, ouvrirLaPage: action.ouvrirLaPage }, { recommande: false, sorte: "discret" });
    change.className = "gestes changer-de-compte";
    change.dataset.boutons = "lien";
    change.children[0].children[0].title = CHANGE_OF_ACCOUNT_HOVER;
    const card = created(doc, "div");
    card.className = "compte-carte";
    card.append(state, said);
    return [card, change, ...suite];
  }
  if ("nonConnecte" in account) return connectionSaid(doc, connection, ITSELF_CONNECT, action);
  const refusal = lineError(doc, sentence(doc, "span", account.refus), account.detail, { classe: "refus" });
  const link = account.lien;
  return [
    refusal,
    actions(doc, [
      ...(link === undefined ? [] : [buttonAction(doc, buttonOfThePage(link), () => action.ouvrirLaPage(link), { recommande: true })]),
      buttonAction(doc, REREAD_THE_ACCOUNT, action.relireLeCompte, { recommande: link === undefined }),
    ]),
  ];
}

/**
 * @param {() => Promise<AccountGitHub> | undefined} ask
 * @param {string} withoutAnswer
 * @param {() => void} render
 */
export function holdTheReadingOfAccount(ask, withoutAnswer, render) {
  /** @type {{ compte?: AccountGitHub }} */
  const state = {};
  let reading = 0;
  async function read() {
    const requested = ++reading;
    delete state.compte;
    render();
    /** @type {AccountGitHub} */
    let readOne;
    try {
      readOne = (await ask()) ?? { refus: withoutAnswer };
    } catch (error) {
      readOne = { refus: withoutAnswer, detail: error instanceof Error ? error.message : String(error) };
    }
    if (requested !== reading) return;
    state.compte = readOne;
    render();
  }
  return { etat: state, lire: read, lireUneFois: () => void (reading === 0 && void read()) };
}

/**
 * @param {{ pont: { compteGitHub?(): Promise<AccountGitHub> }, rendre: () => void }} options
 * @returns {{ etat: { compte?: AccountGitHub }, lire: () => Promise<void>, lireUneFois: () => void, apresLaConnexion: () => void }}
 */
export function holdTheAccount({ pont: bridge, rendre: render }) {
  const reading = holdTheReadingOfAccount(() => bridge.compteGitHub?.(), WITHOUT_ANSWER, render);
  return { ...reading, apresLaConnexion: () => void reading.lire() };
}
