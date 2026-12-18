// @ts-check
// The TODO card, built on the board's card component (components/card): its frame (number, title, size) with the body of one
// of its forms (docs/design.md, spec 7.4). Skin: `card-todo.css`; the gestures' bookkeeping: `answer.js`.
//   question  context, the choices (the recommended one first, with its reason), free text, `Ask the second`, `Open on GitHub`
//   merge     why it waits, the PR, its protected files by path, `Merge`, `Read the change`, a field to ask for a change
//   task      a `human` task: its title and `See what to do on GitHub`
//   sending, sent, not sent: `Sending "<answer>"…`, a small two-line record, `Nothing was sent. Your answer is still here.`
// A click on a choice is the answer; its price is on hover. The text leaves by its button, never by Enter. This module does not
// touch `document`: it receives what creates an element and what each gesture calls.

import { buttonAction, priceSays, recommendationOf, hover } from "../../bricks.js";
import { button as buttonOfTheFamily } from "../button/button.js";
import { card as cardOfTheBoard } from "../card/card.js";
import { OPEN_DESIGN, RETRY, ADD_FILES } from "../../lexicon.js";
import { givenFor, problemsOfFiles, sizeSaid } from "../../todo-card/files.js";
import { rowOfSecond } from "../../todo-card/ask-at-second.js";
import { blockOfAction, actionOfTheQuestion } from "../../todo-card/action.js";

/** @typedef {import("../../bricks.js").Fabrique} Fabrique */
/** @typedef {import("../../../card-todo.ts").CardOfTodo} CardOfTodo */
/** @typedef {import("../../../card-todo.ts").Answer} Answer */
/** @typedef {import("../../../card-todo.ts").Rendered} Rendered */
/** @typedef {import("../../../card-todo.ts").SendSeen} SendSeen */

// The gesture on its way from this view: `postee` waits for the kitchen until the board says what became of that comment or a
// newer one; `refus` did not (all) go: `reponse` to try again, `incertain` when something may be written (a retry then reads GitHub
// first and finishes the missing step; absent, nothing was written).
/**
 * @typedef {{ etape: "repos" }
 *   | { etape: "envoi", reponse: Answer }
 *   | { etape: "postee", reponse: Answer, commentaire: number }
 *   | { etape: "refus", dit: string, detail: string, reponse?: Answer, incertain?: true }} State
 */
/**
 * @typedef {{ vu: "repos" }
 *   | { vu: "envoi" }
 *   | { vu: "attente", reponse: string }
 *   | { vu: "jouee", reponse: string, dit: string }
 *   | { vu: "refus", dit: string, detail: string, reponse?: Answer, incertain?: true }} Seen
 */

/** @type {State} */
export const REPOS = { etape: "repos" };

export const SEND = "send";
export const FIELD = "or answer in your own words";
export const OWN_WORDS_FIELD = "your answer, in your own words";
export const ASK_A_CHANGE = "Ask for a change";
export const SAY_THE_CHANGE = "what should change?";
export const ON_GITHUB = "Open on GitHub";
export const SEE_THE_TASK = "See what to do on GitHub";
export const READ_THE_CHANGE = "Read the change";
export const NOTHING_SENT = "Nothing was sent. Your answer is still here.";
export const CHANGE_ANSWER = "Change my answer";
export const SENDING = (/** @type {string} */ said) => `Sending "${said}"…`;
export const QUEUED = "Sent, waiting for the kitchen";
export const QUEUED_DETAIL = "your answer is posted on the ticket's issue on GitHub: the station reads it at its next tick, and answers under it";
export const PLAYED = "Played by the kitchen";
export const NOT_PLAYED = "not played by the kitchen";
export const RECOMMENDED = "Recommended";
export const DETAILS = "details";
export const IN_MY_WORDS = "answer in my own words";
export const REMOVE_FILE = "Remove";
export const GIVEN = "given";
export const MISSING = "missing";
export const ADD_THIS_FILE = "Add";
export { REQUEST_IN_ROUTE, ASK } from "../../todo-card/ask-at-second.js";
// The free-text field, as the view recognises it to give the keyboard back when the rail is drawn again.
export const FIELD_OF_CARD = "reponse-carte";

/** @param {Answer} answer @param {Rendered | undefined} rendered @returns {State} */
export function afterRendered(answer, rendered) {
  if (rendered === undefined) return { etape: "refus", dit: "this project has no station", detail: "", reponse: answer };
  if ("refus" in rendered) return { etape: "refus", dit: rendered.refus, detail: rendered.detail, reponse: answer, ...(rendered.incertain === true ? { incertain: true } : {}) };
  return { etape: "postee", reponse: answer, commentaire: rendered.commentaire ?? 0 };
}

/** @param {CardOfTodo} card @param {Answer} answer */
export const answerSaid = (card, answer) => ("choix" in answer ? (card.choix[answer.choix - 1]?.texte ?? `choice ${answer.choix}`) : answer.texte);

/** @param {SendSeen} sending @returns {Seen} */
function seenOfBoard(sending) {
  if (sending.etat === "attente") return { vu: "attente", reponse: sending.reponse };
  if (sending.etat === "joue") return { vu: "jouee", reponse: sending.reponse, dit: sending.dit };
  return { vu: "refus", dit: `${NOT_PLAYED}: ${sending.raison}`, detail: sending.dit };
}

// What the card shows: the gesture on its way from here first, else what the board says of the last answer.
/** @param {CardOfTodo} card @param {State} state @returns {Seen} */
export function seenOfTheCard(card, state) {
  const { envoi: sending } = card;
  if (state.etape === "envoi") return { vu: "envoi" };
  if (state.etape === "refus") return { vu: "refus", dit: state.dit, detail: state.detail, ...(state.reponse === undefined ? {} : { reponse: state.reponse }), ...(state.incertain === true ? { incertain: true } : {}) };
  if (state.etape === "postee") return sending !== undefined && sending.commentaire >= state.commentaire ? seenOfBoard(sending) : { vu: "attente", reponse: answerSaid(card, state.reponse) };
  return sending === undefined ? { vu: "repos" } : seenOfBoard(sending);
}

/** @param {Fabrique} doc @param {string} text */
export function detailsOfCard(doc, text) {
  const fold = doc.createElement("details");
  fold.className = "details-carte";
  fold.append(created(doc, "summary", DETAILS));
  for (const paragraph of text.split(/\n{2,}/)) fold.append(created(doc, "p", paragraph));
  return fold;
}

/** @param {Fabrique} doc @param {string} tag @param {string} [text] @param {string} [className] */
function created(doc, tag, text, className) {
  const made = doc.createElement(tag);
  if (text !== undefined) made.textContent = text;
  if (className !== undefined) made.className = className;
  return made;
}

// The files of an answer: the ones the card asks for, each given or missing (with its own `Add`), the ones attached (name, size,

/** @param {Fabrique} doc @param {readonly { chemin: string, quoi: string }[]} asked @param {import("../../../card-todo.ts").AnswerFile[]} attached @param {{ joindre?: (files: import("../../../card-todo.ts").AnswerFile[]) => void, retirer?: (rank: number) => void }} actions */
function setFiles(doc, asked, attached, actions) {
  const block = created(doc, "div", undefined, "fichiers-carte");
  const picker = created(doc, "input");
  picker.type = "file";
  picker.hidden = true;
  /** @type {string | undefined} */
  let forPath;
  picker.addEventListener("change", async () => {
    const picked = Array.from(picker.files ?? []);
    const assigned = forPath;
    forPath = undefined;
    picker.value = "";
    const read = await Promise.all(picked.map(async (/** @type {any} */ one) => ({ nom: String(one.name), ...(assigned === undefined ? {} : { pour: assigned }), octets: new Uint8Array(await one.arrayBuffer()) })));
    if (read.length > 0) actions.joindre?.(read);
  });
  /** @param {string | undefined} path */
  const choose = (path) => {
    forPath = path;
    picker.multiple = path === undefined;
    picker.click();
  };
  if (asked.length > 0) {
    const list = created(doc, "ul", undefined, "fichiers-demandes");
    for (const { chemin: path, quoi: what } of asked) {
      const given = givenFor(path, attached);
      const row = created(doc, "li");
      row.dataset.etat = given === undefined ? "manquant" : "donne";
      row.append(created(doc, "span", path, "mono"), created(doc, "span", what), created(doc, "span", given === undefined ? MISSING : `${GIVEN}: ${given.nom}`, "etat-fichier"));
      if (given === undefined) row.append(buttonOfTheFamily(doc, ADD_THIS_FILE, () => choose(path), { sorte: "discret" }));
      list.append(row);
    }
    block.append(created(doc, "p", "Files asked for", "legende-carte"), list);
  }
  if (attached.length > 0) {
    const list = created(doc, "ul", undefined, "fichiers-joints");
    attached.forEach(({ nom: name, octets: bytes }, rank) => {
      const row = created(doc, "li");
      const remove = buttonOfTheFamily(doc, REMOVE_FILE, () => actions.retirer?.(rank), { sorte: "discret" });
      remove.ariaLabel = `${REMOVE_FILE} ${name}`;
      row.append(created(doc, "span", name, "mono"), created(doc, "span", sizeSaid(bytes.length)), remove);
      list.append(row);
    });
    block.append(list);
  }
  block.append(buttonOfTheFamily(doc, ADD_FILES, () => choose(undefined), { sorte: "secondaire" }), picker);
  return block;
}

// The TODO card of a ticket, in its state. `brouillon`: what the chef typed; `cle` marks the field, so a redrawn rail gives it the
// keyboard back. Without `fiche` the card has no frame (on the sheet, the title is there). `second`: the request to the second.
/**
 * @param {Fabrique} doc
 * @param {number} ticket
 * @param {CardOfTodo} card
 * @param {State} state
 * @param {{ brouillon: string, cle: string, titre?: string, second?: { envoi: true } | { parti: string } | { refus: string }, lectureSeule?: boolean, fichiers?: import("../../../card-todo.ts").AnswerFile[] }} posees
 * @param {{ repondre: (answer: Answer) => void, ecrire: (text: string) => void, demander: () => void, copier?: (text: string) => Promise<unknown> | undefined, ouvrir?: () => void, revue?: () => void, changement?: () => void, changer?: () => void, fiche?: (element: any) => void, joindre?: (files: import("../../../card-todo.ts").AnswerFile[]) => void, retirer?: (rank: number) => void }} actions
 */
export function setCardOfTodo(doc, ticket, card, state, { brouillon: draft, cle: key, titre: title, second, lectureSeule: readOnly = false, fichiers: attached = [] }, actions) {
  const seenOne = seenOfTheCard(card, state);
  const inRoute = seenOne.vu === "envoi";
  const answerInRoute = state.etape === "envoi" ? state.reponse : undefined;
  const { question, resume } = card;
  const sentOne = seenOne.vu === "attente" || seenOne.vu === "jouee";
  // A refusal that carries its answer is a send that did not (all) go; one from the kitchen (not played) leaves the choices back.
  const notSent = seenOne.vu === "refus" && seenOne.reponse !== undefined;
  const form = card.tache === true ? "task" : inRoute ? "sending" : sentOne ? "sent" : notSent ? "not-sent" : card.fusion === undefined ? "question" : "merge";
  const gestures = { openCard: (/** @type {any} */ _, /** @type {any} */ element) => actions.fiche?.(element), openIssue: () => actions.ouvrir?.(), showCard: () => undefined };
  const root = actions.fiche === undefined ? created(doc, "div", undefined, "board-card") : cardOfTheBoard(doc, /** @type {any} */ ({ ticket, title: title ?? `Ticket #${ticket}`, size: "large" }), { gestures });
  if (actions.fiche === undefined) root.dataset.ticket = String(ticket);
  root.dataset.size = sentOne || inRoute ? "small" : "large";
  root.dataset.form = form;
  root.dataset.sorte = card.sorte;
  if (sentOne) root.dataset.envoi = seenOne.vu;
  root.ariaLabel = question === null ? `what #${ticket} awaits from you` : `the question #${ticket} asks you`;

  if (inRoute || sentOne) {
    const said = inRoute ? (answerInRoute === undefined ? "" : answerSaid(card, answerInRoute)) : seenOne.reponse;
    root.append(created(doc, "p", inRoute ? SENDING(said) : `"${said}"`, "reponse-envoyee"));
    if (sentOne) {
      const where = created(doc, "p", undefined, "ou-en-est");
      where.append(created(doc, "span", seenOne.vu === "attente" ? QUEUED : PLAYED), hover(doc, seenOne.vu === "attente" ? QUEUED_DETAIL : seenOne.dit));
      root.append(where);
    }
    return [root];
  }

  if (form === "task") {
    const open = actions.ouvrir;
    if (open !== undefined) root.append(buttonOfTheFamily(doc, SEE_THE_TASK, () => open(), { sorte: "recommande" }));
    return [root];
  }

  // In this order: what happens, the question, the recommended answer, the buttons; the rest is behind "details".
  const head = [];
  if (resume !== undefined) head.push(created(doc, "p", resume, "resume-carte"));
  const action = actionOfTheQuestion(question);
  if (action !== null) head.push(blockOfAction(doc, action, actions.copier ?? (() => undefined)));
  else if (question !== null) head.push(created(doc, "p", question, "question-carte"));
  if (card.fusion !== undefined) {
    const files = created(doc, "ul", undefined, "fichiers-proteges");
    for (const path of card.fusion.fichiers) files.append(created(doc, "li", path, "mono"));
    head.push(created(doc, "p", `PR #${card.fusion.pr}`, "pr-carte mono"), ...(card.fusion.fichiers.length === 0 ? [] : [created(doc, "p", "Protected files", "legende-carte"), files]));
  }
  const recommended = recommendationOf(card);
  if (recommended !== null) head.push(created(doc, "p", `${RECOMMENDED}: ${recommended.texte}${recommended.pourquoi === null ? "" : ` (${recommended.pourquoi})`}`, "recommandation-carte"));
  const remains = card.contexte === undefined ? [] : [detailsOfCard(doc, card.contexte)];

  // A card that takes files: a missing expected file or one over the limit is said in the field, and nothing is sent.
  const takesFiles = card.fichiers !== undefined && card.fusion === undefined && card.design === undefined && !readOnly;
  const asked = card.fichiers ?? [];
  const refusedFiles = created(doc, "p", undefined, "refus refus-fichiers");
  refusedFiles.hidden = true;
  /** @param {Answer} answer */
  const send_ = (answer) => {
    const problems = takesFiles ? problemsOfFiles(asked, attached) : [];
    refusedFiles.hidden = problems.length === 0;
    refusedFiles.textContent = problems.length === 0 ? "" : `Nothing was sent: ${problems.join("; ")}.`;
    if (problems.length === 0) actions.repondre(takesFiles && attached.length > 0 ? { ...answer, fichiers: attached } : answer);
  };

  const choice = created(doc, "div", undefined, "choix-carte");
  card.choix.forEach(({ texte: text, prix: price }, rank) => {
    const group = buttonAction(doc, text, () => send_({ question, choix: rank + 1 }), { recommande: rank + 1 === recommended?.rang });
    const button = group.children?.[0];
    if (button !== undefined) {
      button.className = "choix";
      const cost = priceSays(price);
      if (cost !== "") button.title = cost;
    }
    choice.append(group);
  });
  if (card.fusion !== undefined && actions.changement !== undefined) choice.append(buttonOfTheFamily(doc, READ_THE_CHANGE, actions.changement, { sorte: "secondaire" }));

  const sentence = created(doc, "div", undefined, "phrase");
  const input = created(doc, "textarea");
  input.value = draft;
  input.rows = 2;
  input.placeholder = card.fusion !== undefined ? SAY_THE_CHANGE : card.repondre === undefined ? FIELD : OWN_WORDS_FIELD;
  input.ariaLabel = question === null ? `your answer to #${ticket}, in your own words` : `your answer to #${ticket}'s question, in your own words`;
  input.dataset.cle = key;
  input.dataset.champ = FIELD_OF_CARD;
  const send = buttonAction(doc, card.fusion !== undefined ? ASK_A_CHANGE : (card.repondre ?? SEND), () => send_({ question, texte: input.value }), { prix: card.prixDuTexte });
  const sendButton = send.children?.[0];
  const nothingToSend = (/** @type {string} */ typed) => typed.trim() === "" && !(takesFiles && attached.length > 0);
  if (sendButton !== undefined) sendButton.disabled = nothingToSend(draft);
  input.addEventListener("input", () => {
    actions.ecrire(input.value);
    if (sendButton !== undefined) sendButton.disabled = nothingToSend(input.value);
  });
  sentence.append(input, send);
  // A card with choices folds its field behind a button; without choice, or with a typed text, it stays open.
  const folded = card.choix.length > 0 && draft === "";
  sentence.hidden = folded;
  const openTheField = buttonOfTheFamily(doc, card.fusion !== undefined ? ASK_A_CHANGE : IN_MY_WORDS, undefined, { sorte: "discret" });
  openTheField.className = "en-mes-mots";
  openTheField.hidden = !folded;
  openTheField.addEventListener("click", () => {
    sentence.hidden = false;
    openTheField.hidden = true;
    input.focus?.();
  });

  const files = takesFiles ? [setFiles(doc, asked, attached, actions), refusedFiles] : [];

  const open = actions.ouvrir;
  const onGithub = card.surGithub === true && open !== undefined ? [Object.assign(buttonOfTheFamily(doc, ON_GITHUB, () => open(), { sorte: "discret" }), { className: "sur-github" })] : [];

  const refusal = (/** @type {string} */ text, /** @type {string} */ detail) => Object.assign(created(doc, "p", text, "refus"), { title: detail });
  if (seenOne.vu === "refus" && notSent) {
    // Only when nothing was written does the card say so, with both gestures; otherwise it says what may be written.
    const uncertain = seenOne.incertain === true;
    const reason = created(doc, "p", seenOne.dit.replace(/^nothing was sent: (.)/, (_, first) => first.toUpperCase()), "refus-raison");
    const retry = buttonOfTheFamily(doc, RETRY, () => actions.repondre(/** @type {Answer} */ (seenOne.reponse)), { sorte: "recommande" });
    const why = created(doc, "div", undefined, "refus-carte");
    why.append(refusal(uncertain ? seenOne.dit : NOTHING_SENT, seenOne.detail), ...(uncertain ? [retry] : [reason, retry, buttonOfTheFamily(doc, CHANGE_ANSWER, actions.changer, { sorte: "secondaire" })]));
    root.append(...head, why, ...onGithub);
  } else if (readOnly) root.append(...head, ...onGithub, ...remains);
  // A design review has no choice and no field: one button opens its screen.
  else if (card.design !== undefined && actions.revue !== undefined) root.append(...head, buttonOfTheFamily(doc, OPEN_DESIGN[card.design], actions.revue, { sorte: "recommande" }), ...onGithub, ...remains);
  else root.append(...head, choice, openTheField, sentence, ...files, ...onGithub, ...remains);
  if (seenOne.vu === "refus" && !notSent) root.append(refusal(seenOne.dit, seenOne.detail));

  root.append(rowOfSecond(doc, ticket, second, actions.demander));
  return [root];
}
