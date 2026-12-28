// @ts-check
import { created } from "../components/element/element.js";
import { questionsOfCards } from "./questions-of-cards.js";
import { card as cardOfTheBoard } from "../components/card/card.js";
import { FIELD_OF_CARD } from "../components/card-todo/card-todo.js";
import { resolvedBetweenTime } from "./resolved-between-time.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @typedef {object} EnvOfCardsResolved
 * @property {Document} document
 * @property {HTMLElement} rail
 * @property {any} heldCard
 * @property {(name: string) => any} tableauOf
 * @property {Map<string, string>} draftsOfCards
 * @property {Map<string, string | null | undefined>} questionsOfDrafts
 * @property {() => { nom: string } | undefined} current
 * @property {(project: Project) => void} setRail
 * @property {(project: Project, ticket: number) => Promise<void>} openIssue
 * @property {(text: string, gesture?: () => void, kind?: import("../components/button/button.js").Kind) => any} button
 */

/** @param {EnvOfCardsResolved} env */
export function holdTheCardsResolved(env) {
  const { document, rail, heldCard, draftsOfCards, questionsOfDrafts } = env;

  /**
 * @param {HTMLElement} cardItem
 * @param {string | undefined} said
 */
  function tellTheCardResolved(cardItem, said) {
    const before = [...cardItem.children].find(({ className }) => className === "resolue-entre-temps");
    if (said === undefined) return before?.remove();
    if (before !== undefined) return void (before.textContent = said);
    const line = created(document, "p", said, "resolue-entre-temps");
    const sentence = [...cardItem.children].find(({ className }) => className === "phrase");
    if (sentence === undefined) cardItem.append(line);
    else sentence.after(line);
  }

  /** @param {Project} project */
  function keepTheCardInMain(project) {
    const inMain = heldCard.held();
    if (inMain === undefined || inMain.project !== project.nom || !rail.contains(inMain.entry)) return false;
    rail.hidden = false;
    inMain.frozen = true;
    const board = env.tableauOf(project.nom);
    if (board !== undefined) tellTheCardResolved(inMain.card, resolvedBetweenTime(board.rail, inMain.ticket, inMain.question));
    return true;
  }

  /**
 * @param {Project} project
 * @param {import("../../facts.ts").Rail} readOne
 */
  function setTheCardsResolved(project, readOne) {
    const scopes = questionsOfCards(project, readOne.colonnes);
    return [...draftsOfCards].flatMap(([key, text]) => {
      if (!key.startsWith(`${project.nom}#`) || scopes.has(key) || text.trim() === "") return [];
      const ticket = Number(key.slice(project.nom.length + 1));
      const cardItem = cardOfTheBoard(document, /** @type {any} */ ({ ticket, title: `Ticket #${ticket}`, size: "large" }), { gestures: { openIssue: () => void env.openIssue(project, ticket), openCard: () => undefined, showCard: () => undefined } });
      cardItem.children[1]?.remove();
      cardItem.dataset.form = "kept";
      cardItem.ariaLabel = `your answer to #${ticket}, kept after its card left TODO`;
      const asked = questionsOfDrafts.get(key);
      if (asked != null) cardItem.append(created(document, "p", asked, "question-carte"));
      const sentence = created(document, "div", "", "phrase");
      const input = Object.assign(document.createElement("textarea"), { value: text, rows: 2, ariaLabel: `your text for #${ticket}` });
      input.dataset.cle = key;
      input.dataset.champ = FIELD_OF_CARD;
      input.addEventListener("input", () => void draftsOfCards.set(key, input.value));
      const setAside = env.button("dismiss", () => {
        draftsOfCards.delete(key);
        questionsOfDrafts.delete(key);
        heldCard.release(cardItem, false);
        if (env.current()?.nom === project.nom) env.setRail(project);
      }, "discret");
      setAside.title = "forget this text: nothing was sent, and nothing will be";
      sentence.append(input, setAside);
      cardItem.append(sentence);
      tellTheCardResolved(cardItem, resolvedBetweenTime(readOne, ticket, undefined));
      return [heldCard.hold(project, ticket, undefined, cardItem, cardItem)];
    });
  }

  return { keepTheCardInMain, setTheCardsResolved };
}
