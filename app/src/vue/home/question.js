// @ts-check
// A question of Home, full screen on a narrow window (#5323, spec 7.6): a back button with the ticket and its project, then the
// TODO card of that ticket (components/card-todo), which says the answer's way: `Sending "<answer>"…`, the sent record, or
// `Nothing was sent. Your answer is still here.` with `Try again`. The cards that wait for the chef are listed here too.
// It touches no `document`: it receives what creates an element. Its skin is `question.css`.
import { seenOfTheCard } from "../components/card-todo/card-todo.js";
import { button } from "../components/button/button.js";
import { nameOf } from "./home.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {{ projet: string, ticket: number, todo: import("../../card-todo.ts").CardOfTodo }} Card */

export const BACK = "Back to Home";

// The cards that wait for the chef, one list over the projects read: the "Awaiting you" column of each, with its question. A
// project that is read only, or a card already answered, is not in it.
/**
 * @param {{ nom: string }[]} projects
 * @param {(project: any) => import("../../facts.ts").Drawable | undefined} heldOf
 * @param {string} column
 * @param {(project: any, ticket: number, todo: Card["todo"]) => import("../components/card-todo/card-todo.js").State} stateOf
 * @returns {Card[]}
 */
export function cardsAwaiting(projects, heldOf, column, stateOf) {
  return projects.flatMap((project) => {
    const held = heldOf(project);
    if (held === undefined || !("tableau" in held) || held.tableau.lectureSeule !== undefined) return [];
    return (held.tableau.rail.colonnes.find(({ nom }) => nom === column)?.cartes ?? []).flatMap(({ ticket, todo, attendu: expected }) => {
      if (!expected || todo === undefined || (todo.question === null && todo.choix.length === 0)) return [];
      const seen = seenOfTheCard(todo, stateOf(project, ticket, todo)).vu;
      return seen === "attente" || seen === "jouee" ? [] : [{ projet: project.nom, ticket, todo }];
    });
  });
}

/** @param {Fabrique} doc @param {{ ticket: number, projet: string, couleur?: string, carte: any, retour: () => void }} question */
export function setTheQuestion(doc, { ticket, projet: project, couleur: color, carte: card, retour: back }) {
  const head = Object.assign(doc.createElement("header"), { className: "entete-de-la-question" });
  head.append(button(doc, BACK, back, { sorte: "secondaire" }), nameOf(doc, `#${ticket} · ${project}`, color));
  const body = Object.assign(doc.createElement("div"), { className: "corps-de-la-question" });
  body.append(card);
  return [head, body];
}
