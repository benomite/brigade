// @ts-check

import { lineError } from "../components/line-error/line-error.js";
import { buttonAction } from "../components/action-button/action-button.js";
import { READ_OF, NOT_REACHED } from "../lexicon/lexicon.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */
/** @typedef {import("../../facts.ts").Card} Card */
/** @typedef {{ document: Document, brigade: Record<string, any>, block: (tag: string, text: string) => HTMLElement, actions: Map<string, import("../../card-actions.ts").Proposes[] | { sans: string }>, isOpen: (project: Project, card: Card) => boolean, render: () => void, openIssue: (project: Project, ticket: number) => unknown, openPr: (project: Project, ticket: number) => unknown }} Env */

/**
 * @param {Env} env
 * @param {Project} project
 * @param {Card} cardItem
 */
export function renderCardActions(env, project, cardItem) {
  const { document, block } = env;
  const { ticket } = cardItem;
  const key = `${project.nom}#${ticket}`;
  const section = document.createElement("section");
  section.className = "gestes-fiche";
  section.ariaLabel = `what you can do on #${ticket}`;
  const proposes = env.actions.get(key);
  if (proposes === undefined) {
    section.append(block("p", READ_OF("what can be done")));
    return section;
  }
  if ("sans" in proposes) {
    section.append(lineError(document, NOT_REACHED("actions"), proposes.sans));
    return section;
  }
  const list = document.createElement("ul");
  for (const suggests of proposes.filter(({ id }) => id !== "second")) {
    const line = document.createElement("li");
    line.dataset.geste = suggests.id;
    line.append(...renderCardAction(env, project, ticket, suggests));
    list.append(line);
  }
  section.append(list);
  return section;
}

/**
 * @param {Env} env
 * @param {Project} project
 * @param {number} ticket
 * @param {import("../../card-actions.ts").Proposes} suggests
 * @returns {HTMLElement[]}
 */
export function renderCardAction(env, project, ticket, suggests) {
  const { id, libelle: wording, prix: price } = suggests;
  /**
   * @param {() => void} gesture
   * @param {string} help
   */
  const action = (gesture, help) => {
    const pose = buttonAction(env.document, wording, gesture, { prix: price });
    pose.children[0].title = help;
    return pose;
  };
  return [id === "issue" ? action(() => void env.openIssue(project, ticket), `open issue #${ticket} in the browser`) : action(() => void env.openPr(project, ticket), `open #${ticket}'s merged PR in the browser`)];
}

/**
 * @param {Env} env
 * @param {Project} project
 * @param {Card} cardItem
 */
export async function readActions(env, project, cardItem) {
  const { ticket, ouvrable: openable, attendu: expected } = cardItem;
  /** @type {import("../../card-actions.ts").Proposes[] | { sans: string }} */
  let readOnes;
  try {
    readOnes = (await env.brigade.gestesDeFiche({ ticket, ouvrable: openable, attendu: expected })) ?? [];
  } catch (error) {
    readOnes = { sans: `what can be done was not read: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (!env.isOpen(project, cardItem)) return;
  env.actions.set(`${project.nom}#${ticket}`, readOnes);
  env.render();
}
