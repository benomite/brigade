// @ts-check
import { seenOfTheCard } from "../components/card-todo/card-todo.js";
import { button } from "../components/button/button.js";
import { nameOf } from "./home.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {{ projet: string, ticket: number, todo: import("../../card-todo.ts").CardOfTodo }} Card */

export const BACK = "Back to Home";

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
