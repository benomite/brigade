// @ts-check
// The gestures of the TODO card (card-todo.js): the answer on its way, the text typed so far, the request to the second. What the
// view owns (its maps, its redraw, its openings) comes in `env`. Refused, the card keeps its answer: `Try again` sends it again,
// and the main process reads GitHub first when something may be written, so an answer is never posted twice.

import { setCardOfTodo, afterRendered, REPOS } from "./card-todo.js";

/** @typedef {import("../../../card-todo.ts").CardOfTodo} CardOfTodo */
/** @typedef {import("../../../card-todo.ts").Answer} Answer */
/** @typedef {import("../../../bar.ts").Shown["projets"][number]} Project */
/** What the view lends: the maps it owns, and what a gesture calls. @typedef {Record<string, any> & { answers: Map<string, { question: string | null, etat: import("./card-todo.js").State }>, drafts: Map<string, string>, questions: Map<string, string | null>, seconds: Map<string, any> }} Env */

// The gesture on its way from here on the TODO card of a ticket, for the question it shows; at rest otherwise.
/** @param {Env} env @param {Project} project @param {number} ticket @param {CardOfTodo} todo */
export function stateOfTheCard({ answers }, project, ticket, todo) {
  const heldOne = answers.get(`${project.nom}#${ticket}`);
  return heldOne !== undefined && heldOne.question === todo.question ? heldOne.etat : REPOS;
}

// The files the chef attached to the answer of a card, by project and ticket: kept while the card is redrawn and after a refusal,
// dropped once the answer is posted.
/** @type {Map<string, import("../../../card-todo.ts").AnswerFile[]>} */
export const attachments = new Map();

// The chef's answer to a TODO card leaves through the main process, one at a time.
/** @param {Env} env @param {Project} project @param {number} ticket @param {Answer} answer */
export async function answerAtTheCard(env, project, ticket, answer) {
  const key = `${project.nom}#${ticket}`;
  if (env.answers.get(key)?.etat.etape === "envoi") return;
  env.release(project.nom, ticket);
  const set = (/** @type {import("./card-todo.js").State} */ state) => {
    env.answers.set(key, { question: answer.question, etat: state });
    env.redraw(project);
  };
  set({ etape: "envoi", reponse: answer });
  /** @type {import("../../../card-todo.ts").Rendered | undefined} */
  let rendered;
  try {
    rendered = await env.brigade.repondreCarte(project.nom, ticket, answer);
  } catch (error) {
    // The main process did not answer: whether something was written is not known.
    rendered = { refus: "Your answer may not have reached GitHub", detail: error instanceof Error ? error.message : String(error), incertain: true };
  }
  const next = afterRendered(answer, rendered);
  if (next.etape === "postee") {
    env.drafts.delete(key);
    attachments.delete(key);
  }
  set(next);
  if (next.etape === "postee") env.readFacts();
}

// The TODO card of a ticket, in the state of its answer. `frame`: on the rail, with its number and title; on a sheet, without.
/** @param {Env} env @param {Project} project @param {number} ticket @param {CardOfTodo} todo @param {{ title?: string, openSheet?: (element: any) => void }} [frame] */
export function setTheCardOfTodo(env, project, ticket, todo, { title, openSheet } = {}) {
  const key = `${project.nom}#${ticket}`;
  const second = env.seconds.get(key);
  return setCardOfTodo(
    env.document,
    ticket,
    todo,
    stateOfTheCard(env, project, ticket, todo),
    { brouillon: env.drafts.get(key) ?? "", cle: key, ...(title === undefined ? {} : { titre: title }), ...(second === undefined ? {} : { second }), ...(env.readOnly(project) ? { lectureSeule: true } : {}), fichiers: attachments.get(key) ?? [] },
    {
      repondre: (answer) => void answerAtTheCard(env, project, ticket, answer),
      ecrire: (text) => {
        env.drafts.set(key, text);
        env.questions.set(key, todo.question ?? todo.resume ?? null);
      },
      joindre: (added) => {
        attachments.set(key, [...(attachments.get(key) ?? []), ...added]);
        env.questions.set(key, todo.question ?? todo.resume ?? null);
        env.redraw(project);
      },
      retirer: (rank) => {
        attachments.set(key, (attachments.get(key) ?? []).filter((_, at) => at !== rank));
        env.redraw(project);
      },
      demander: () => void env.askAtSecond(project, ticket, () => env.brigade.passerAuSecond(project.nom, ticket, todo.question)),
      copier: (text) => navigator.clipboard?.writeText(text),
      ouvrir: () => env.openIssue(project, ticket),
      changement: () => env.openChange(project, ticket),
      revue: () => env.openDesign(project, ticket),
      changer: () => {
        env.answers.delete(key);
        env.redraw(project);
      },
      ...(openSheet === undefined ? {} : { fiche: openSheet }),
    },
  );
}
