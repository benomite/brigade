// @ts-check

import { buttonAction } from "../components/action-button/action-button.js";
import { hover } from "../components/hover/hover.js";
import { lineError } from "../components/line-error/line-error.js";
import { connectionSaid } from "../add-project/connection.js";
import { NOT_STILL } from "../lexicon/lexicon.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../account/connection-github.ts").StartOfConnection} StartOfConnection */
/** @typedef {import("../../account/connection-github.ts").EndOfConnection} EndOfConnection */
/** @typedef {{ seConnecterAGitHub?(): Promise<StartOfConnection>, surConnexionGitHub?(receive: (end: EndOfConnection) => void): void, ouvrirLaPage?(url: string): Promise<boolean> }} BridgeOfConnection */

export const TITLE = "Sign in to GitHub";
export const EXPECTED = "Sign in with your GitHub account to see your projects.";
export const HELP =
  "Brigade reads your projects, their tickets and their stations on GitHub, under your own account: no station is involved. GitHub shows a one-time code here; type it on the GitHub page that opens. This phone then keeps its GitHub access in its vault — uninstalling the app forgets it.";
export const ITSELF_CONNECT = "sign in with GitHub";
const NOT_OF_CONNECTION = "The GitHub sign-in could not be started on this phone.";

/**
 * @param {HTMLElement} place
 * @param {Fabrique} doc
 * @param {{ pont: BridgeOfConnection, apres: (account: string | null) => void }} options
 */
export function holdConnectionGitHub(place, doc, { pont: bridge, apres: after }) {
  const card = doc.createElement("section");
  card.className = "connexion-github";
  const title = doc.createElement("h2");
  title.textContent = TITLE;
  title.append(hover(doc, HELP));
  const expected = doc.createElement("p");
  expected.className = "attendu";
  expected.textContent = EXPECTED;
  const suite = doc.createElement("div");
  suite.className = "suite-de-connexion";
  suite.ariaLive = "polite";
  card.append(title, expected, suite);
  place.replaceChildren(card);

  /** @type {{ enRoute: true } | StartOfConnection | EndOfConnection | undefined} */
  let connection;
  const awaiting = () => connection !== undefined && ("enRoute" in connection || "code" in connection);
  const set = () => {
    suite.replaceChildren(
      ...connectionSaid(doc, connection, ITSELF_CONNECT, {
        seConnecter: () => void itselfConnect(),
        ouvrirLaPage: (url) => void bridge.ouvrirLaPage?.(url),
      }),
    );
  };
  /** @param {EndOfConnection} end */
  const finish = (end) => {
    if ("connecte" in end) {
      connection = undefined;
      return after(end.compte ?? null);
    }
    connection = end;
    set();
  };

  async function itselfConnect() {
    if (awaiting()) return;
    connection = { enRoute: true };
    set();
    /** @type {StartOfConnection} */
    let start;
    try {
      start = (await bridge.seConnecterAGitHub?.()) ?? { refus: NOT_OF_CONNECTION };
    } catch (error) {
      start = { refus: NOT_OF_CONNECTION, detail: error instanceof Error ? error.message : String(error) };
    }
    if (!("code" in start)) return finish(start);
    connection = start;
    set();
  }
  bridge.surConnexionGitHub?.((end) => {
    if (awaiting()) finish(end);
  });
  set();
}

/**
 * @param {Fabrique} doc
 * @param {string | null} account
 */
function setConnected(doc, account) {
  const line = doc.createElement("p");
  line.className = "connecte";
  if (account === null) line.append("This phone is signed in to GitHub.");
  else {
    const name = doc.createElement("code");
    name.className = "mono";
    name.textContent = account;
    line.append("Signed in to GitHub as ", name, ".");
  }
  line.append(hover(doc, "This phone reads your projects on GitHub under this account."));
  return line;
}

/**
 * @param {Fabrique} doc
 * @param {{ liste?: import("../bridge.d.ts").ListOfPhone }} telephone
 * @param {number} projects
 * @param {() => void} reconnecter
 * @returns {HTMLElement[]}
 */
export function setTheListGitHub(doc, { liste: list }, projects, reconnecter) {
  /** @param {string} text */
  const sentence = (text) => {
    const line = doc.createElement("p");
    line.textContent = text;
    return line;
  };
  if (list === undefined) return projects > 0 ? [] : [sentence("Your projects on GitHub: first read in progress…")];
  if (list.lue) return projects > 0 ? [] : [sentence(`${NOT_STILL("project served by your stations")} A project is added from a computer.`)];
  if (list.reason === "oublie") {
    const line = lineError(doc, "GitHub no longer accepts this phone's sign-in.", `${list.said} — the access was revoked on GitHub, or it expired.`);
    line.dataset.etat = "oublie";
    line.append(buttonAction(doc, "sign in again", reconnecter, { recommande: true }));
    return [line];
  }
  const line = lineError(doc, list.reason === "injoignable" ? "This phone cannot reach GitHub." : "GitHub did not give your projects.", `${list.said}. This phone tries again every 30 s.`);
  line.dataset.etat = "injoignable";
  return [line];
}

/**
 * @param {HTMLElement} place
 * @param {HTMLElement} frame
 * @param {Fabrique} doc
 * @param {{ github?: { compte: string | null } } | undefined} phone
 * @param {{ pont: BridgeOfConnection, apres: (account: string | null) => void }} options
 */
export function holdConnectionOfPhone(place, frame, doc, phone, { pont: bridge, apres: after }) {
  if (phone === undefined) return;
  place.hidden = false;
  if (phone.github !== undefined) {
    place.className = "fait";
    place.replaceChildren(setConnected(doc, phone.github.compte));
    return;
  }
  frame.hidden = true;
  holdConnectionGitHub(place, doc, {
    pont: bridge,
    apres: (account) => {
      place.className = "fait";
      place.replaceChildren(setConnected(doc, account));
      frame.hidden = false;
      after(account);
    },
  });
}
