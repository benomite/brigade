// @ts-check
import { button } from "../components/button/button.js";
import { THIS_COMPUTER } from "../lexicon/lexicon.js";
import { connectionSaid } from "../addition-project/connection.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../bridge.d.ts").Prerequisites} Prerequisites */
/** @typedef {import("../bridge.d.ts").StateOfPrerequisite} StateOfPrerequisite */
/** @typedef {import("../../account/connection-github.ts").StartOfConnection} StartOfConnection */
/** @typedef {import("../../account/connection-github.ts").EndOfConnection} EndOfConnection */
/** @typedef {{ prerequis(): Promise<Prerequisites>, seConnecterAClaude?(): Promise<import("../bridge.d.ts").ResultOfClaudeLogin>, seConnecterAGitHub?(): Promise<StartOfConnection>, surConnexionGitHub?(receive: (end: EndOfConnection) => void): void, ouvrirLaPage?(url: string): Promise<boolean> }} BridgeOfWelcome */

export const TITLE = "Welcome";
export const WHAT = "Brigade cooks your tickets on its own: you write them on GitHub, and it brings you back pull requests to merge.";
export const ALL_READY = `Everything Brigade needs is ready on ${THIS_COMPUTER}.`;
export const GO_ON = "Continue";
export const INSTALLED = "I installed it";
export const CHECKING = `Checking ${THIS_COMPUTER}…`;
export const NOT_CHECKED = `Brigade could not check ${THIS_COMPUTER}. Close the app and open it again.`;
const SIGN_IN = "Sign in with GitHub";
const LOG_IN = "Log in to Claude";

/** @param {StateOfPrerequisite} one */
const stateSaid = (one) => {
  if (one.state === "ready") return one.login === undefined ? "Ready" : `Signed in as ${one.login}`;
  if (one.state === "signed-out") return one.id === "claude" ? "Not logged in" : "Not signed in";
  if (one.state === "missing") return "Not installed";
  return "Could not be checked";
};

/**
 * @param {HTMLElement} place @param {Fabrique} doc
 * @param {{ pont: BridgeOfWelcome, apres: () => void }} options `apres`: the newcomer goes on.
 */
export async function holdWelcome(place, doc, { pont: bridge, apres: after }) {
  /** @param {string} tag @param {string} className @param {string} [text] */
  const made = (tag, className, text = "") => Object.assign(doc.createElement(tag), { className, textContent: text });
  /** @type {Prerequisites | undefined} */
  let seen;
  /** @type {Map<string, string>} */
  const said = new Map();
  /** @type {{ enRoute: true } | StartOfConnection | EndOfConnection | undefined} */
  let github;
  let claudeRunning = false;

  const check = async () => {
    try {
      seen = await bridge.prerequis();
    } catch {
      seen = undefined;
      said.set("*", NOT_CHECKED);
    }
    draw();
  };

  const githubInRoute = () => github !== undefined && ("enRoute" in github || "code" in github);
  async function signIn() {
    if (githubInRoute()) return;
    github = { enRoute: true };
    listenToGitHub();
    draw();
    /** @type {StartOfConnection} */
    let start;
    try {
      start = (await bridge.seConnecterAGitHub?.()) ?? { refus: "The GitHub sign-in could not be started. Open the terminal and run `gh auth login`." };
    } catch (error) {
      start = { refus: "The GitHub sign-in could not be started.", detail: error instanceof Error ? error.message : String(error) };
    }
    if ("code" in start) {
      github = start;
      return draw();
    }
    finishGitHub(start);
  }
  /** @param {EndOfConnection} end */
  function finishGitHub(end) {
    if ("connecte" in end) {
      github = undefined;
      return void check();
    }
    github = end;
    draw();
  }
  let listening = false;
  const listenToGitHub = () => {
    if (listening) return;
    listening = true;
    bridge.surConnexionGitHub?.((end) => {
      if (githubInRoute()) finishGitHub(end);
    });
  };

  async function logInToClaude() {
    if (claudeRunning) return;
    claudeRunning = true;
    said.delete("claude");
    draw();
    try {
      const result = (await bridge.seConnecterAClaude?.()) ?? { state: /** @type {const} */ ("failed"), reason: "Claude Code could not be logged in from here. Run `claude auth login` in a terminal." };
      if (result.state === "failed") said.set("claude", result.reason);
      else if (result.state === "cancelled") said.set("claude", "The login was cancelled. Click Log in to Claude to try again.");
    } catch (error) {
      said.set("claude", `The Claude Code login could not be started: ${error instanceof Error ? error.message : String(error)}.`);
    }
    claudeRunning = false;
    await check();
  }

  /** @param {StateOfPrerequisite} one */
  function row(one) {
    const item = made("li", "prerequis");
    item.dataset.prerequis = one.id;
    item.dataset.etat = one.state;
    const dot = made("span", `point ${one.state === "ready" ? "pret" : "manque"}`);
    dot.ariaHidden = "true";
    const name = made("strong", "nom-du-prerequis", one.name);
    const state = made("span", "etat-du-prerequis", stateSaid(one));
    item.append(dot, name, state);
    const action = one.action;
    if (one.state !== "ready" && action !== undefined) {
      const place = made("div", "geste-du-prerequis");
      if (action.kind === "app" && action.id === "claude-login") {
        const logIn = button(doc, claudeRunning ? "Logging in… finish in your browser" : LOG_IN, () => void logInToClaude(), { sorte: "recommande" });
        logIn.disabled = claudeRunning;
        place.append(logIn);
      } else if (action.kind === "app") {
        place.append(...connectionSaid(doc, github, SIGN_IN, { seConnecter: () => void signIn(), ouvrirLaPage: (url) => void bridge.ouvrirLaPage?.(url) }));
      } else if (action.kind === "install") {
        place.append(
          made("span", "mots-du-prerequis", `Install it from ${action.page}`),
          button(doc, action.label, () => void bridge.ouvrirLaPage?.(action.page), { sorte: "recommande" }),
          button(doc, INSTALLED, () => void check()),
        );
      } else place.append(made("span", "mots-du-prerequis", action.words), button(doc, "Check again", () => void check()));
      item.append(place);
    }
    const note = said.get(one.id);
    if (note !== undefined) item.append(made("p", "refus-du-prerequis", note));
    return item;
  }

  function draw() {
    const list = made("ul", "prerequis-liste");
    for (const one of seen?.items ?? []) list.append(row(one));
    const children = [made("h2", "titre-de-bienvenue", TITLE), made("p", "quoi-de-bienvenue", WHAT)];
    if (seen === undefined) children.push(made("p", "attente-de-bienvenue", said.get("*") ?? CHECKING));
    else {
      children.push(list);
      if (seen.ready) children.push(made("p", "pret-de-bienvenue", ALL_READY), button(doc, GO_ON, () => void close(), { sorte: "recommande", grand: true }));
    }
    place.replaceChildren(...children);
  }
  const close = () => {
    place.hidden = true;
    place.replaceChildren();
    after();
  };

  place.hidden = false;
  draw();
  await check();
}
