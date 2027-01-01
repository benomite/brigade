// @ts-check
import { button } from "../components/button/button.js";
import { THIS_COMPUTER } from "../lexicon/lexicon.js";
import { connectionSaid } from "../add-project/connection.js";
import { endpointFields } from "../components/endpoint-fields/endpoint-fields.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../bridge.d.ts").Prerequisites} Prerequisites */
/** @typedef {import("../bridge.d.ts").StateOfPrerequisite} StateOfPrerequisite */
/** @typedef {import("../bridge.d.ts").StateOfEngine} StateOfEngine */
/** @typedef {import("../components/endpoint-fields/endpoint-fields.js").EndpointDraft} EndpointDraft */
/** @typedef {import("../../settings-of-the-station.ts").Change} Change */
/** @typedef {import("../../account/connection-github.ts").StartOfConnection} StartOfConnection */
/** @typedef {import("../../account/connection-github.ts").EndOfConnection} EndOfConnection */
/** @typedef {{ prerequis(): Promise<Prerequisites>, seConnecterAClaude?(): Promise<import("../bridge.d.ts").ResultOfClaudeLogin>, seConnecterAGitHub?(): Promise<StartOfConnection>, surConnexionGitHub?(receive: (end: EndOfConnection) => void): void, ouvrirLaPage?(url: string): Promise<boolean>, ecrireReglagesDeLaStation?(change: Change): Promise<{ fait: string } | import("../../settings-of-the-station.ts").Refusal> }} BridgeOfWelcome */

export const TITLE = "Welcome";
const WHAT = "Brigade cooks your tickets on its own: you write them on GitHub, and it brings you back pull requests to merge.";
const ALL_READY = `Everything Brigade needs is ready on ${THIS_COMPUTER}.`;
const GO_ON = "Continue";
const GO_ON_WITH = (/** @type {string} */ engine) => `Continue with ${engine}`;
const ENGINES = `Brigade cooks on one engine of your choice: any one of these, ready on ${THIS_COMPUTER}, is enough.`;
const NOT_WRITTEN = "this app cannot change the station's engine";
const INSTALLED = "I installed it";
const CHECKING = `Checking ${THIS_COMPUTER}…`;
const NOT_CHECKED = `Brigade could not check ${THIS_COMPUTER}. Close the app and open it again.`;
const SIGN_IN = "Sign in with GitHub";
const LOG_IN = "Log in to Claude";
const CLAUDE_LOGIN = "claude-login";

/** @param {StateOfPrerequisite | StateOfEngine} one */
const stateSaid = (one) => {
  if (one.state === "ready") return "login" in one && one.login !== undefined ? `Signed in as ${one.login}` : "Ready";
  if (one.state === "signed-out") return one.action?.kind === "app" && one.action.id === CLAUDE_LOGIN ? "Not logged in" : "Not signed in";
  if (one.state === "missing") return "Not installed";
  if (one.state === "not-set") return "Not set up";
  return "Could not be checked";
};

/**
 * @param {HTMLElement} place
 * @param {Fabrique} doc
 * @param {{ pont: BridgeOfWelcome, apres: () => void }} options
 */
export async function holdWelcome(place, doc, { pont: bridge, apres: after }) {
  /**
   * @param {string} tag
   * @param {string} className
   * @param {string} [text]
   */
  const made = (tag, className, text = "") => Object.assign(doc.createElement(tag), { className, textContent: text });
  /** @type {Prerequisites | undefined} */
  let seen;
  /** @type {Map<string, string>} */
  const said = new Map();
  /** @type {{ enRoute: true } | StartOfConnection | EndOfConnection | undefined} */
  let github;
  let claudeRunning = false;
  /** @type {EndpointDraft} */
  let endpointDraft = { baseUrl: "", model: "", key: "" };
  let writing = false;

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
    said.delete(CLAUDE_LOGIN);
    draw();
    try {
      const result = (await bridge.seConnecterAClaude?.()) ?? { state: /** @type {const} */ ("failed"), reason: "Claude Code could not be logged in from here. Run `claude auth login` in a terminal." };
      if (result.state === "failed") said.set(CLAUDE_LOGIN, result.reason);
      else if (result.state === "cancelled") said.set(CLAUDE_LOGIN, "The login was cancelled. Click Log in to Claude to try again.");
    } catch (error) {
      said.set(CLAUDE_LOGIN, `The Claude Code login could not be started: ${error instanceof Error ? error.message : String(error)}.`);
    }
    claudeRunning = false;
    await check();
  }

  /**
   * @param {Change} change
   * @param {string} noteOf
   */
  async function writeTheEngine(change, noteOf) {
    if (writing) return false;
    writing = true;
    said.delete(noteOf);
    draw();
    /** @type {{ fait: string } | { refus: string, detail?: string }} */
    let written;
    try {
      written = (await bridge.ecrireReglagesDeLaStation?.(change)) ?? { refus: NOT_WRITTEN };
    } catch (error) {
      written = { refus: NOT_WRITTEN, detail: error instanceof Error ? error.message : String(error) };
    }
    writing = false;
    if ("refus" in written) said.set(noteOf, [written.refus, written.detail].filter(Boolean).join(": "));
    return !("refus" in written);
  }

  /** @param {import("../components/endpoint-fields/endpoint-fields.js").EndpointGiven} endpoint */
  async function saveTheEndpoint(endpoint) {
    if (await writeTheEngine({ engine: "endpoint", endpoint }, "endpoint")) endpointDraft = { baseUrl: "", model: "", key: "" };
    await check();
  }

  /** @param {StateOfEngine} one */
  async function continueWith(one) {
    if (seen?.engine === one.id || (await writeTheEngine({ engine: one.id }, "*"))) return close();
    draw();
  }

  /** @param {StateOfPrerequisite | StateOfEngine} one */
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
      if (action.kind === "endpoint") {
        place.append(...endpointFields(doc, { saved: null, draft: endpointDraft, busy: writing }, { save: (endpoint) => void saveTheEndpoint(endpoint), typed: (draft) => void (endpointDraft = draft) }));
      } else if (action.kind === "app" && action.id === CLAUDE_LOGIN) {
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
    const note = said.get(one.id) ?? (action?.kind === "app" ? said.get(action.id) : undefined);
    if (note !== undefined) item.append(made("p", "refus-du-prerequis", note));
    return item;
  }

  /** @param {Prerequisites} read */
  function wayOn(read) {
    const ready = read.engines.filter((one) => one.state === "ready");
    const chosen = ready.find((one) => one.id === read.engine);
    const others = ready.filter((one) => one !== chosen);
    const buttons = [
      ...(chosen === undefined ? [] : [button(doc, GO_ON, () => void continueWith(chosen), { sorte: "recommande", grand: true })]),
      ...others.map((one, at) => button(doc, GO_ON_WITH(one.name), () => void continueWith(one), chosen === undefined && at === 0 ? { sorte: "recommande", grand: true } : {})),
    ];
    for (const one of buttons) one.disabled = writing;
    const next = made("div", "suite-de-bienvenue");
    next.append(...buttons);
    const refusal = said.get("*");
    return [made("p", "pret-de-bienvenue", ALL_READY), next, ...(refusal === undefined ? [] : [made("p", "refus-du-prerequis", refusal)])];
  }

  function draw() {
    const children = [made("h2", "titre-de-bienvenue", TITLE), made("p", "quoi-de-bienvenue", WHAT)];
    if (seen === undefined) children.push(made("p", "attente-de-bienvenue", said.get("*") ?? CHECKING));
    else {
      const list = made("ul", "prerequis-liste");
      for (const one of seen.items) list.append(row(one));
      const engines = made("ul", "prerequis-liste moteurs-de-bienvenue");
      for (const one of seen.engines) engines.append(row(one));
      children.push(list, made("p", "quoi-de-bienvenue", ENGINES), engines);
      if (seen.ready) children.push(...wayOn(seen));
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
