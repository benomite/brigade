// @ts-check
// The gestures of the sheet: open the issue, the PR, ask the second (card-actions.ts), one button each. What a click does is read on
// the right, in the second; what does not leave is said under the list. What the view owns comes in `env`.

import { lineError } from "./components/line-error/line-error.js";
import { buttonAction } from "./bricks.js";
import { READ_OF, NOT_REACHED } from "./lexicon.js";

/** @typedef {import("../bar.ts").Shown["projets"][number]} Project */
/** @typedef {import("../facts.ts").Card} Card */
/** @typedef {{ document: Document, brigade: Record<string, any>, block: (tag: string, text: string) => HTMLElement, actions: Map<string, import("../card-actions.ts").Proposes[] | { sans: string }>, issues: Map<string, { envoi: string } | { fait: string, detail: string } | { second: true }>, refusals: Map<string, { dit: string, detail: string }>, isOpen: (project: Project, card: Card) => boolean, render: () => void, openIssue: (project: Project, ticket: number) => unknown, openPr: (project: Project, ticket: number) => unknown, ask: (ticket: number) => unknown }} Env */

/** @param {Env} env @param {Project} project @param {Card} cardItem */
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
  const issue = env.issues.get(key);
  const list = document.createElement("ul");
  // The field of the conversation is the way to the second now: no `Ask the second` button.
  for (const suggests of proposes.filter(({ id }) => id !== "second")) {
    const line = document.createElement("li");
    line.dataset.geste = suggests.id;
    line.append(...renderCardAction(env, project, ticket, suggests, issue !== undefined && "envoi" in issue));
    list.append(line);
  }
  section.append(list);
  const refusal = env.refusals.get(key);
  if (refusal !== undefined) {
    section.append(lineError(document, refusal.dit, refusal.detail, { classe: "refus" }));
  }
  // What left: on its way, done — what the station answered on hover —, or written in the second.
  if (issue !== undefined) {
    const said = block("p", "envoi" in issue ? `${issue.envoi}: sent, waiting for the answer…` : "fait" in issue ? issue.fait : "sent to the second: its answer is in the Second tab");
    said.className = "dit";
    said.ariaLive = "polite";
    if ("fait" in issue && issue.detail !== "") said.title = issue.detail;
    section.append(said);
  }
  return section;
}

// What a gesture of the sheet lays: its button, its price on hover. `busy`: a gesture of the sheet waits for its answer — none leaves.
/** @param {Env} env @param {Project} project @param {number} ticket @param {import("../card-actions.ts").Proposes} suggests @param {boolean} busy @returns {HTMLElement[]} */
export function renderCardAction(env, project, ticket, suggests, busy) {
  const { id, libelle: wording, prix: price } = suggests;
  /** @param {() => void} gesture @param {string} [help] */
  const action = (gesture, help) => {
    const pose = buttonAction(env.document, wording, gesture, { prix: price });
    if (help !== undefined) pose.children[0].title = help;
    if (busy) pose.children[0].disabled = true;
    return pose;
  };
  switch (id) {
    case "issue":
      return [action(() => void env.openIssue(project, ticket), `open issue #${ticket} in the browser`)];
    case "pr":
      return [action(() => void env.openPr(project, ticket), `open #${ticket}'s merged PR in the browser`)];
    case "second": {
      const request = action(() => void env.ask(ticket), `write into the second a request about #${ticket} — nothing is sent: you press Enter`);
      const target = request.children[0];
      target.className = "demander";
      target.dataset.geste = "demande";
      return [request];
    }
  }
}

// The gestures of this card's sheet, asked of the main process. An answer that is no longer the open card's — the reading changed it
// meanwhile — is not laid.
/** @param {Env} env @param {Project} project @param {Card} cardItem */
export async function readActions(env, project, cardItem) {
  const { ticket, ouvrable: openable, attendu: expected } = cardItem;
  /** @type {import("../card-actions.ts").Proposes[] | { sans: string }} */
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
