// @ts-check
import { created } from "../components/element/element.js";
import { card as cardOfTheBoard } from "../components/card/card.js";
import { pill as pillOfTheFamily } from "../components/pill/pill.js";
import { detailsOfCard } from "../components/card/todo.js";
import { setTheCardOfTodo as setTheCardOfTodoOf } from "../components/card/todo-answer.js";
import { rowOfSecond } from "../components/card/todo-ask-at-second.js";
import { isRed } from "../todo/todo.js";
import { lineParked } from "../kitchen/kitchen.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @typedef {object} EnvOfCardsOfOthers
 * @property {Document} document
 * @property {any} brigade
 * @property {HTMLElement} rail
 * @property {Map<string, unknown>} heldOnes
 * @property {() => Project | undefined} current
 * @property {(project: Project) => void} setRail
 * @property {(error: unknown) => string} messageOf
 * @property {() => ReturnType<typeof import("../components/card/opened.js").openCardOf>} sheet
 * @property {() => any} heldCard
 * @property {() => any} todoEnv
 * @property {Map<string, any>} requestsAtSecond
 * @property {(project: Project, ticket: number) => Promise<void>} openIssue
 * @property {(project: Project, ticket: number, write?: () => Promise<any>) => Promise<void>} askAtSecond
 */

/** @param {EnvOfCardsOfOthers} env */
export function holdTheCardsOfOthers(env) {
  const { document } = env;
  /** @type {Map<string, { titre: string } | { sans: string } | undefined>} */
  const titles = new Map();

  /**
 * @param {Project} project
 * @param {import("../../facts.ts").Card} cardItem
 */
  function renderCardOfOthers(project, cardItem) {
    const { ticket, titre: title, ouvrable: openable, attendu: expected } = cardItem;
    const cardKey = `${project.nom}#${ticket}`;
    if (title === undefined && openable && !titles.has(cardKey)) void readTitle(project, ticket);
    const named = title ?? /** @type {{ titre?: string } | undefined} */ (titles.get(cardKey))?.titre;
    if (expected && cardItem.todo !== undefined) {
      const [made] = setTheCardOfTodoOf(env.todoEnv(), project, ticket, cardItem.todo, { title: named, openSheet: (element) => env.sheet().open(project, cardItem, element) });
      return env.heldCard().hold(project, ticket, cardItem.todo.question, made, made);
    }
    const asksTheChef = expected || isRed(cardItem);
    const gestures = {
      openIssue: () => { if (openable) void env.openIssue(project, ticket); },
      openCard: (/** @type {unknown} */ _, /** @type {HTMLElement} */ element) => env.sheet().open(project, cardItem, element),
      showCard: () => undefined,
    };
    const made = cardOfTheBoard(document, /** @type {any} */ ({ ticket, title: named ?? `Ticket #${ticket}`, size: asksTheChef ? "large" : "medium", ...(cardItem.ligne === undefined ? {} : { fact: { text: cardItem.ligne } }) }), { gestures });
    const number = /** @type {HTMLElement} */ (made.children[0]?.children[0]);
    if (!openable) number.title = "the address GitHub returned for this ticket is not https: the app does not open it";
    if (asksTheChef && cardItem.qui === undefined) made.children[0]?.append(pillOfTheFamily(document, "awaiting", "awaiting you"));
    made.addEventListener("click", (/** @type {Event} */ event) => {
      const target = /** @type {Element | null | undefined} */ (event.target);
      if (target?.closest?.("button, a, summary, input, textarea, select, form") || String(globalThis.getSelection?.() ?? "") !== "") return;
      env.sheet().open(project, cardItem, made);
    });
    if (cardItem.parque !== undefined) {
      made.dataset.parque = "";
      made.append(lineParked(document, cardItem.parque));
    }
    if (cardItem.signal !== undefined) made.append(created(document, "p", cardItem.signal, "signal"));
    if (expected && cardItem.chef !== undefined) {
      made.dataset.form = "read";
      made.append(detailsOfCard(document, cardItem.chef.texte));
    }
    if (expected) {
      const second = env.requestsAtSecond.get(cardKey);
      made.append(rowOfSecond(document, ticket, second, () => void env.askAtSecond(project, ticket, () => env.brigade.passerAuSecond(project.nom, ticket, null))));
    }
    return made;
  }

  /**
 * @param {Project} project
 * @param {number} ticket
 */
  async function readTitle(project, ticket) {
    const key = `${project.nom}#${ticket}`;
    titles.set(key, undefined);
    try {
      titles.set(key, (await env.brigade.lireTitre(project.nom, ticket)) ?? { sans: "no address" });
    } catch (error) {
      titles.set(key, { sans: env.messageOf(error) });
    }
    if (env.current()?.nom === project.nom && !env.rail.hidden && env.heldOnes.has(project.nom)) env.setRail(/** @type {Project} */ (env.current()));
  }

  return { renderCardOfOthers, titles };
}
