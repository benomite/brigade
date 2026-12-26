// @ts-check
// The Second screen of the phone (#6407): a project's conversation with its second, as the ticket sheet's conversation on a phone
// draws one (sheet/sheet.js) — the chef's messages and the second's, oldest first, the field and `Send` at the bottom —, read
// from the project's channel gist (account/second/second-phone.ts, through the bridge). Each state is one sentence with its reason.
// This module does not touch `document`: it receives what creates an element (a fake in the tests). Skin: `second-phone.css`.

import { button } from "../components/button/button.js";
import { block } from "../bricks.js";
import { RETRY } from "../lexicon.js";
import { renderMarkdown } from "./markdown.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../../../../runtime/src/shared/second-of-phone.ts").SecondOfPhone} State */
/** @typedef {import("../../../../runtime/src/shared/second-of-phone.ts").MessageOfSecond} Message */
/** @typedef {{ projet: string, etat: State | undefined, champ: any, brouillon: string, surBrouillon: (text: string) => void, envoyer: (text: string) => void, relire: () => void, ouvrirLien: (url: string) => void }} Model */

export const KEY_OF_DRAFTS = "brigade.brouillons-du-second";
export const SENTENCES = {
  reading: "Reading the conversation on GitHub…",
  empty: (/** @type {string} */ project) => `Nothing said yet. Your first message goes to the second of ${project}, which answers from a station.`,
  answering: "The second is answering… this screen reads GitHub every 15 seconds, and the answer appears here.",
  noStation: "No station of this project is running, so no answer will come until one runs.",
  sending: "Sending your message…",
  failed: (/** @type {string} */ reason) => `The second could not answer: ${reason}`,
  notSent: (/** @type {string} */ reason) => `Your message did not go through: ${reason}. Your text is kept in the field.`,
  notRead: (/** @type {string} */ reason) => `The conversation could not be read: ${reason}`,
  paused: (/** @type {string} */ until) => `GitHub's quota is used up until ${until}, so nothing is read or sent until then.`,
};

/** @param {string} at */
function timeOf(at) {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? "" : `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
const WHERE = { phone: "phone", computer: "computer", station: "station" };

/** @param {Fabrique} doc @param {Message} message @param {Model} m */
function renderMessage(doc, message, m) {
  const made = doc.createElement("div");
  made.className = message.de === "chef" ? "message-chef" : "message-second";
  made.dataset.id = message.id;
  const meta = block(doc, "span", `${message.de === "chef" ? "" : "second · "}${WHERE[message.ou]} ${timeOf(message.at)}`.trim(), "ou");
  made.append(meta, renderMarkdown(doc, message.texte, m.ouvrirLien));
  return made;
}

/** @param {Fabrique} doc @param {Model} m */
export function renderSecondOfPhone(doc, m) {
  const state = m.etat;
  const section = doc.createElement("section");
  section.className = "conversation-telephone";
  section.ariaLabel = `the conversation with the second of ${m.projet}`;
  const thread = doc.createElement("div");
  thread.className = "fil-telephone";
  thread.ariaLive = "polite";
  const messages = state?.messages ?? [];
  const sending = state?.enEnvoi !== undefined;
  /** @param {string} className @param {string} etat @param {string} text @param {any[]} [more] */
  const line = (className, etat, text, more = []) => {
    const made = doc.createElement("p");
    made.className = className;
    made.dataset.etat = etat;
    made.append(block(doc, "span", text), ...more);
    return made;
  };

  if (state === undefined || (!state.lue && state.lecture === undefined)) thread.append(line("lecture", "lecture", SENTENCES.reading));
  else if (messages.length === 0 && state.lecture === undefined && state.envoi === undefined && !sending) thread.append(line("vide", "vide", SENTENCES.empty(m.projet)));
  for (const message of messages) {
    thread.append(renderMessage(doc, message, m));
    if (message.etat === "failed") thread.append(line("erreur-fil", "erreur", SENTENCES.failed(message.raison ?? "no reason was given"), [button(doc, RETRY, () => m.envoyer(message.texte), { grand: true })]));
  }
  if (sending) thread.append(block(doc, "p", SENTENCES.sending, "attente"));
  else if (state?.attend === true) {
    const waiting = block(doc, "p", SENTENCES.answering, "attente");
    waiting.dataset.etat = "attente";
    thread.append(waiting);
  }
  if (state?.sansStation === true) thread.append(line("sans-station", "sans-station", SENTENCES.noStation));
  if (state?.pause !== undefined) thread.append(line("pause", "pause", SENTENCES.paused(timeOf(state.pause) || state.pause)));
  if (state?.lecture !== undefined) thread.append(line("erreur-fil", "erreur", SENTENCES.notRead(state.lecture), [button(doc, RETRY, m.relire, { grand: true })]));
  if (state?.envoi !== undefined) {
    const kept = state.envoi.texte;
    thread.append(line("erreur-fil", "erreur", SENTENCES.notSent(state.envoi.raison), [button(doc, RETRY, () => m.envoyer(kept), { grand: true })]));
  }

  const field = m.champ;
  field.className = "champ-second";
  field.ariaLabel = `message to the second of ${m.projet}`;
  field.placeholder = `Ask the second of ${m.projet}…`;
  field.disabled = sending;
  const send = () => {
    const text = field.value;
    if (sending || text.trim() === "") return;
    m.envoyer(text);
  };
  const go = button(doc, "Send", send, { sorte: "recommande", grand: true });
  go.className = `${go.className} envoyer`.trim();
  go.disabled = sending;
  const foot = doc.createElement("div");
  foot.className = "pied-fil";
  foot.append(field, go);
  section.append(thread, foot);
  return section;
}

/** @param {{ getItem(key: string): string | null, setItem(key: string, value: string): void } | undefined} storage @returns {Map<string, string>} */
function readDrafts(storage) {
  try {
    const read = JSON.parse(storage?.getItem(KEY_OF_DRAFTS) ?? "{}");
    return new Map(Object.entries(read !== null && typeof read === "object" ? read : {}).filter(([, text]) => typeof text === "string" && text !== "").map(([name, text]) => [name, /** @type {string} */ (text)]));
  } catch {
    return new Map();
  }
}

/**
 * The screen, mounted in `root`: shown for a project, it asks the bridge to read the channel and draws what comes back; the chef's
 * text is a draft per project, kept in the view's storage; a send goes to the channel and the answer comes by `surSecond`.
 * @param {{ document: Fabrique, racine: any, pont: any, stockage: { getItem(key: string): string | null, setItem(key: string, value: string): void } | undefined }} options
 */
export function mountTheSecondOfPhone({ document: doc, racine: root, pont: bridge, stockage: storage }) {
  /** @type {Map<string, State>} */
  const states = new Map();
  const drafts = readDrafts(storage);
  /** @type {Map<string, any>} */
  const fields = new Map();
  /** @type {string | undefined} */
  let shown;
  const keep = () => {
    try {
      storage?.setItem(KEY_OF_DRAFTS, JSON.stringify(Object.fromEntries(drafts)));
    } catch {
      // Without storage the draft lives while the app runs.
    }
  };
  /** @param {string} project */
  const fieldOf = (project) => {
    let field = fields.get(project);
    if (field === undefined) {
      field = doc.createElement("textarea");
      field.value = drafts.get(project) ?? "";
      field.rows = 2;
      field.addEventListener("input", () => void setDraft(project, field.value));
      fields.set(project, field);
    }
    return field;
  };
  /** @param {string} project @param {string} text */
  const setDraft = (project, text) => {
    if (text === "") drafts.delete(project);
    else drafts.set(project, text);
    keep();
  };
  /** @param {string} project @param {State} state */
  const receive = (project, state) => {
    states.set(project, state);
    // A send that did not go through gives the text back to the field when nothing new was written there.
    if (state.envoi !== undefined && fieldOf(project).value === "") {
      fieldOf(project).value = state.envoi.texte;
      setDraft(project, state.envoi.texte);
    }
    if (project === shown) draw();
  };
  /** @param {string} project @param {string} text */
  async function send(project, text) {
    const field = fieldOf(project);
    if (field.value === text) {
      field.value = "";
      setDraft(project, "");
    }
    try {
      const state = await bridge.envoyerAuSecond?.(project, text);
      if (state !== undefined) receive(project, state);
    } catch (error) {
      receive(project, { ...(states.get(project) ?? { projet: project, lue: false, messages: [], attend: false }), envoi: { texte: text, raison: error instanceof Error ? error.message : String(error) } });
    }
  }
  function draw() {
    if (shown === undefined) return;
    const project = shown;
    const field = fieldOf(project);
    // A redraw takes the field out of the page and puts it back: the keyboard stays with it.
    const focused = field.ownerDocument?.activeElement === field;
    root.replaceChildren(
      renderSecondOfPhone(doc, {
        projet: project,
        etat: states.get(project),
        champ: field,
        brouillon: drafts.get(project) ?? "",
        surBrouillon: (/** @type {string} */ text) => setDraft(project, text),
        envoyer: (/** @type {string} */ text) => void send(project, text),
        relire: () => void bridge.regarderLeSecond?.(project),
        ouvrirLien: (/** @type {string} */ url) => void bridge.ouvrirLeLien?.(url),
      }),
    );
    if (focused) field.focus();
    const thread = root.children?.[0]?.children?.[0];
    if (thread !== undefined && "scrollHeight" in thread) thread.scrollTop = thread.scrollHeight;
  }
  bridge.surSecond?.(receive);
  return {
    // The Second screen of `project` is shown; nothing: it is left, and nothing is read for it any more.
    show(/** @type {string | undefined} */ project) {
      if (project === shown) return;
      shown = project;
      if (project === undefined) return void bridge.regarderLeSecond?.(undefined);
      draw();
      void bridge.regarderLeSecond?.(project);
    },
    // What a screen shows, as the view draws it again (a resize, a tab): the same state, the same draft.
    draw,
    state: (/** @type {string} */ project) => states.get(project),
    draft: (/** @type {string} */ project) => drafts.get(project) ?? "",
  };
}
