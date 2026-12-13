// @ts-check
// L'écran de la démo, sur l'accueil : sans projet, l'offre « Try Brigade on a demo repository » ; un clic crée le dépôt, l'ouvre et lance
// la cuisine sur cet ordinateur ; puis le ticket est suivi à chaque étape, `Merge` une fois sa PR prête, et `Add your own project`.
// Ce module ne touche pas `document` : il reçoit de quoi créer un élément (bricks.js), et rend des éléments.
import { buttonAction, created } from "../bricks.js";
import { RETRY, THIS_COMPUTER } from "../lexicon.js";
import { lineError } from "../components/line-error/line-error.js";
import { setKitchenStopped } from "../components/kitchen-stopped/kitchen-stopped.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {import("../bridge.d.ts").Step} Step */
/** @typedef {{ state: "ready", repository: string, issue: { url: string } } | { state: "failed", reason: string, signIn?: true }} Created */
/** @typedef {{ stage: "offer" | "creating" | "served" } | { stage: "failed", reason: string, signIn?: true } | { stage: "following", repository: string, issue: number, step: Step, pr?: number, merging?: boolean, reason?: string }} State */
/** @typedef {{ create(): void, merge(): void, addOwn(): void, signIn(): void, restart(): void }} Actions */
export const SIGN_IN = "Sign in to GitHub";
export const OFFER = "Try Brigade on a demo repository we create for you";
export const CREATE = "Create the demo";
export const CREATING = "Creating the demo repository on your GitHub account…";
export const OR_ADD_OWN = "or add your own project";
export const MERGE = "Merge";
export const ADD_OWN = "Add your own project";
export const SERVED = "Served: that was the whole loop.";
export const UNANSWERED = `The demo could not be created: the app gave no answer. ${RETRY}.`;
/** @type {ReadonlyArray<readonly [Step, string]>} */
export const STEPS = [["queued", "Queued"], ["cooking", `Taken by a cook on ${THIS_COMPUTER}`], ["pr-open", "Pull request open"], ["ready", "Ready to merge"], ["merged", "Served"]];

// `stopped` : la cuisine de cet ordinateur est arrêtée (components/kitchen-stopped/) — rien n'y prendra le ticket ; la carte le dit, avec
// le bouton qui la relance.
/** @param {Fabrique} doc @param {State} state @param {Actions} action @param {{ why: string }} [stopped] */
export function setTheDemo(doc, state, action, stopped) {
  const root = created(doc, "section");
  root.className = "demo carte";
  root.ariaLabel = "Demo";
  if (state.stage === "offer" || state.stage === "failed") {
    root.append(created(doc, "p", OFFER));
    if (state.stage === "failed") root.append(lineError(doc, state.reason, "", { classe: "refus" }));
    const again = state.stage === "failed" && state.signIn === true;
    if (again) root.append(buttonAction(doc, SIGN_IN, action.signIn, { recommande: true }));
    root.append(buttonAction(doc, CREATE, action.create, { recommande: !again }), buttonAction(doc, OR_ADD_OWN, action.addOwn, { sorte: "discret" }));
  } else if (state.stage === "creating") {
    root.append(created(doc, "p", CREATING));
  } else if (state.stage === "served") {
    root.append(created(doc, "p", SERVED), buttonAction(doc, ADD_OWN, action.addOwn, { recommande: true }));
  } else if (state.stage === "following") {
    const at = STEPS.findIndex(([step]) => step === state.step);
    const list = created(doc, "ol");
    STEPS.forEach(([, label], rank) => {
      const item = created(doc, "li", label);
      item.dataset.etat = rank < at ? "fait" : rank === at ? "en-cours" : "a-venir";
      list.append(item);
    });
    root.append(list);
    if (state.reason !== undefined) root.append(lineError(doc, state.reason, "", { classe: "refus" }));
    if (state.step === "ready" && state.merging !== true) root.append(buttonAction(doc, MERGE, action.merge, { recommande: true }));
  }
  if (stopped !== undefined && state.stage !== "offer" && state.stage !== "failed") root.append(setKitchenStopped(doc, stopped, action.restart));
  return root;
}

/**
 * Ce que la démo tient : son étape, le ticket suivi toutes les `every` ms tant qu'il n'est pas servi. `render` redessine l'accueil.
 * @param {{ pont: import("../bridge.d.ts").Bridge, render: () => void, openAddition: () => void, every?: (poll: () => void, ms: number) => unknown, stop?: (timer: unknown) => void }} env
 */
export function holdTheDemo({ pont: brigade, render, openAddition, every = (poll, ms) => setInterval(poll, ms), stop = (timer) => clearInterval(/** @type {any} */ (timer)) }) {
  /** @type {State} */
  let state = { stage: "offer" };
  /** @type {unknown} */
  let timer;
  /** @param {State} next */
  const set = (next) => {
    state = next;
    render();
  };
  async function follow() {
    if (state.stage !== "following") return;
    const { repository, issue } = state;
    const read = await brigade.suivreLaDemo?.(repository, issue).catch(() => undefined);
    const now = state;
    if (now.stage !== "following" || now.merging === true) return;
    if (read === undefined || read.state === "failed") return set({ ...now, reason: read?.reason ?? "The app gave no answer." });
    if (read.step === "merged") return done();
    set({ stage: "following", repository, issue, step: read.step, ...(read.pr === undefined ? {} : { pr: read.pr }) });
  }
  function done() {
    stop(timer);
    set({ stage: "served" });
  }
  async function create() {
    set({ stage: "creating" });
    /** @type {Created | undefined} */
    const made = await brigade.creerLaDemo?.().catch(() => undefined);
    if (made === undefined) return set({ stage: "failed", reason: UNANSWERED });
    if (made.state === "failed") return set({ stage: "failed", reason: made.reason, ...(made.signIn === true ? { signIn: true } : {}) });
    set({ stage: "following", repository: made.repository, issue: Number(/(\d+)\/?$/.exec(made.issue.url)?.[1] ?? 1), step: "queued" });
    timer = every(() => void follow(), 5_000);
    void follow();
  }
  // Se reconnecter depuis la carte d'échec : connecté, la démo repart ; sinon la raison du refus reste à l'écran.
  async function signIn() {
    set({ stage: "creating" });
    const start = await brigade.seConnecterAGitHub?.().catch(() => undefined);
    if (start !== undefined && "connecte" in start) return create();
    if (start !== undefined && "code" in start) return set({ stage: "failed", reason: `GitHub is waiting for you: enter the code ${start.code} on ${start.page}, then choose Create the demo.` });
    set({ stage: "failed", reason: start !== undefined && "refus" in start ? start.refus : "GitHub sign-in could not be started: the app gave no answer.", signIn: true });
  }
  async function merge() {
    if (state.stage !== "following" || state.pr === undefined || state.merging === true) return;
    const { repository, pr } = state;
    const before = state;
    set({ ...before, merging: true });
    const merged = await brigade.fusionnerLaDemo?.(repository, pr).catch(() => undefined);
    if (merged?.state === "merged") return done();
    set({ ...before, merging: false, reason: merged?.reason ?? "The app gave no answer." });
  }
  // Under the welcome sheet the offer is not seen yet: `hold()` while it is open, `release()` when the newcomer goes on.
  let held = false;
  /** @param {boolean} noProject */
  function offered(noProject) {
    if (noProject && !held && state.stage === "offer") void brigade.noterEtape?.("demo-offered");
  }
  return {
    hold: () => void (held = true),
    release: () => void (held = false),
    /** @param {Fabrique} doc @param {boolean} noProject @param {{ why: string }} [stopped] @returns {HTMLElement | undefined} */
    see: (doc, noProject, stopped) => (offered(noProject), noProject || state.stage !== "offer" ? setTheDemo(doc, state, { create: () => void create(), signIn: () => void signIn(), merge: () => void merge(), addOwn: () => { state = { stage: "offer" }; openAddition(); }, restart: () => void brigade.relancerLaStation?.() }, stopped) : undefined),
    state: () => state,
  };
}
