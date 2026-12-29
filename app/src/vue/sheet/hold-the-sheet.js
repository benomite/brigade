// @ts-check
import { renderSheet, waitsForRow } from "./sheet.js";
import { renderCardActions } from "./actions.js";
import { setTheCardOfTodo as setTheCardOfTodoOf } from "../components/card/todo-answer.js";
import { shortDuration } from "../kitchen-board/kitchen-board.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @typedef {object} EnvOfSheet
 * @property {Document} document
 * @property {any} brigade
 * @property {HTMLElement} card
 * @property {HTMLElement} rail
 * @property {HTMLElement} content
 * @property {() => boolean} narrow
 * @property {(text: string, gesture?: () => void, kind?: import("../components/button/button.js").Kind) => any} button
 * @property {(error: unknown) => string} messageOf
 * @property {() => ReturnType<typeof import("../components/card/opened.js").openCardOf>} sheet
 * @property {() => any} talks
 * @property {() => any} actionsEnv
 * @property {() => any} todoEnv
 * @property {() => Map<string, { titre: string } | { sans: string } | undefined>} titles
 */

/** @param {EnvOfSheet} env */
export function holdTheSheet(env) {
  const { sheet, talks, actionsEnv, todoEnv, titles } = env;
  /** @type {Map<string, import("../../details-github.ts").Details>} */
  const detailsOfCards = new Map();

  function renderCard() {
    const opened = sheet().one;
    env.card.hidden = opened === undefined;
    env.rail.inert = !env.content.hidden || !env.card.hidden;
    if (opened === undefined) return env.card.replaceChildren();
    const { project, card: cardItem } = opened;
    const { ticket, fiche, tableau: board } = cardItem;
    const key = `${project.nom}#${ticket}`;
    const one = board?.carte;
    const priority = "valeur" in fiche.priorite ? [["priority", fiche.priorite.valeur]] : [];
    const lines = one === undefined ? [...priority, ...cardItem.dit.filter(({ libelle }) => libelle !== "right now").map(({ libelle, valeur }) => [libelle, valeur])] : [
      ...(one.durationMs === undefined ? [] : [["time", shortDuration(one.durationMs)]]),
      ...(one.tries > 0 ? [["tries", `${one.tries} of 3`]] : []),
      ...(one.epic === undefined ? [] : [["epic", `#${one.epic}`]]),
      ...(one.pr === null ? [] : [["PR", `#${one.pr.number}${one.lines === undefined ? "" : `, +${one.lines.added} \u2212${one.lines.removed}`}`]]),
      ...(one.waitsFor === undefined || one.waitsFor.length === 0 ? [] : [waitsForRow(one.waitsFor)]),
    ];
    const close = Object.assign(env.button(env.narrow() ? "Back to the project" : "Close", sheet().close, "discret"), { className: "fermer", title: env.narrow() ? "back to the project (Esc)" : "close the sheet (Esc)" });
    env.card.ariaLabel = `the sheet of #${ticket}`;
    env.card.replaceChildren(
      ...renderSheet(env.document, {
        projet: project.nom,
        ticket,
        colonne: board?.colonne ?? cardItem.etape,
        titre: one?.title ?? ("valeur" in fiche.titre ? fiche.titre.valeur : /** @type {{ titre?: string } | undefined} */ (titles().get(key))?.titre),
        fait: one === undefined ? fiche.attendu : (one.action ?? one.fact?.text),
        ...(one?.byRole === undefined ? {} : { byRole: one.byRole, total: one.tokens }),
        lignes: /** @type {[string, string][]} */ (lines),
        details: detailsOfCards.get(key),
        bouton: (text, gesture) => env.button(text, gesture),
        fermer: close,
        relire: () => void readDetails(project, cardItem),
        conversation: talks().conversations.get(key),
        ...(talks().refusals.has(key) ? { refus: talks().refusals.get(key) } : {}),
        brouillon: talks().drafts.get(key) ?? "",
        surBrouillon: (text) => void talks().drafts.set(key, text),
        envoyer: (text) => void talks().send(project, ticket, text),
        gestes: renderCardActions(actionsEnv(), project, cardItem),
        pied: cardItem.attendu && cardItem.todo !== undefined ? setTheCardOfTodoOf(todoEnv(), project, ticket, cardItem.todo) : [],
      }),
    );
  }
  /**
 * @param {Project} project
 * @param {import("../../facts.ts").Card} cardItem
 */
  async function readDetails(project, cardItem) {
    const { ticket, tableau: board } = cardItem;
    const key = `${project.nom}#${ticket}`;
    detailsOfCards.delete(key);
    renderCard();
    const one = board?.carte;
    /** @type {import("../../details-github.ts").Details} */
    let read;
    try {
      read = await env.brigade.lireDetailsDeFiche(project.nom, ticket, one?.pr?.number ?? null, { key: JSON.stringify([board?.colonne, one?.tries, one?.pr, one?.mergedAt]), ...(one?.waitsFor === undefined ? {} : { waitsFor: one.waitsFor }), ...(one?.epic === undefined ? {} : { epic: one.epic }) });
    } catch (error) {
      read = { sans: `not read: ${env.messageOf(error)}` };
    }
    if (!sheet().cardOf(project, ticket) || sheet().one?.card !== cardItem) return;
    detailsOfCards.set(key, read);
    renderCard();
  }

  return { renderCard, readDetails };
}
