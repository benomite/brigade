// @ts-check
// The Agents tab of a project's view beside Rail, Stations and Settings: every agent of the kitchen (manager, cook, pass,
// supervisor, closer), even when none is at work, each in a raised block: its role's mark and what it is for in one line, what it
// does now with its ticket or that it is idle and since when, and its last actions, dated, in plain words, each opening its
// ticket. All of it is read from GitHub (agents/source.js); a reading that fails says the agents were not reached, its detail
// on hover. Nothing is made up in place of a reading.
// This module does not touch `document`: it receives what creates an element (bricks.js).

import { lineError } from "../components/line-error/line-error.js";
import { lineEmpty } from "../components/line-empty/line-empty.js";
import { READING, NOT_REACHED, NOT_STILL } from "../lexicon.js";
import { durationInClear } from "../project/delay.js";
import { AGENT_ROLES, roleMark } from "../components/role-mark/role-mark.js";
import { source } from "./source.js";
import { roleMark, AGENT_ROLES } from "../components/role-mark/role-mark.js";
import { sentenceOfTop } from "../stations-tab/state.js";

/** @typedef {import("../bricks.js").Fabrique} Fabrique */
/** @typedef {import("./source.js").Agent} Agent */

const TITLE = "The agents";
const UNREADABLE = "The agents' reading is not readable";
export const NO_ACTION = NOT_STILL("action read");
const NOW = "Now";
const IDLE = "Idle";
export const NO_STATION = "No station serves this project, so the closer cannot run.";
export const NOT_READ = "The stations are not read yet, so whether the closer can run is not known.";
export const RUNS_THERE = (/** @type {string} */ where) => `${where} cooks this project: its closer runs there, and its state is not read here.`;
const WAITING = "Waiting for its next pass";

const isText = (/** @type {unknown} */ value) => typeof value === "string";
const isTicket = (/** @type {any} */ one) => typeof one?.ticket === "number" && isText(one.url);
/** @param {unknown} readOne @returns {readOne is import("./source.js").Agents} */
const isReading = (readOne) => {
  const { agents } = /** @type {any} */ (readOne) ?? {};
  return (
    Array.isArray(agents) &&
    agents.every(
      (one) =>
        isText(one?.agent) && isText(one.purpose) && (one.idleSince === null || isText(one.idleSince)) &&
        Array.isArray(one.now) && one.now.every((/** @type {any} */ work) => isTicket(work) && (work.since === null || isText(work.since)) && (work.station === null || isText(work.station))) &&
        (one.closer === undefined || (typeof one.closer.station === "boolean" && (one.closer.reason === null || isText(one.closer.reason)) && (one.closer.last === null || (isTicket(one.closer.last) && isText(one.closer.last.at))))) &&
        Array.isArray(one.actions) && one.actions.every((/** @type {any} */ action) => isTicket(action) && isText(action.at) && isText(action.words)),
    )
  );
};

/** @param {Error | unknown} error */
const detailOf = (error) => (error instanceof Error ? error.message : String(error));
const since = (/** @type {string} */ at, /** @type {number} */ now) => durationInClear(now - Date.parse(at));

// The tab, laid in `element`. `lire(project)` reads the agents again; `montrer(project)` reads them only for another project than the one read.
// `stations(project)`: what the Stations tab says of the project (its three-way state, stations-tab/state.js), asked when this computer's station does not serve it.
/** @typedef {{ lues: boolean, haut: import("../stations-tab/state.js").Top, servantes: readonly { nom: string, ici: boolean }[] }} OfStations */
/** @param {Fabrique} doc @param {{ maintenant?: () => number, stations?: (project: string) => OfStations | undefined }} [options] */
export function holdTheAgents(doc, { maintenant: now = Date.now, stations } = {}) {
  const element = doc.createElement("section");
  element.className = "agents";
  element.ariaLabel = TITLE;
  /** @type {string | undefined} */
  let project;
  /** @type {import("./source.js").Agents | { ligne: string, detail: string } | null} */
  let state = null;
  let notOpened = "";
  let request = 0;

  /** @param {string} tag @param {string} className @param {string} [text] */
  const made = (tag, className, text) => {
    const created = doc.createElement(tag);
    created.className = className;
    if (text !== undefined) created.textContent = text;
    return created;
  };
  // A ticket's link: it opens the address the reading gave, or says it was not opened.
  /** @param {string} text @param {number} ticket @param {string} url */
  const link = (text, ticket, url) => {
    const created = made("button", "agent-lien", text);
    created.type = "button";
    created.title = `open #${ticket} on GitHub`;
    created.addEventListener("click", () =>
      void source.ouvrir(url).then(
        (opened) => ((notOpened = opened ? "" : `#${ticket} was not opened`), render()),
        () => ((notOpened = `#${ticket} was not opened`), render()),
      ),
    );
    return created;
  };

  // Why the closer shows no state of its own: nothing read, no station at all, or another station that cooks the project.
  const withoutHere = () => {
    const of = project === undefined ? undefined : stations?.(project);
    if (of === undefined || !of.lues) return NOT_READ;
    if (of.haut.etat === "personne") return NO_STATION;
    const others = of.servantes.filter(({ ici }) => !ici).map(({ nom }) => nom);
    return of.haut.etat === "cuit" && others.length > 0 ? RUNS_THERE(others.join(", ")) : sentenceOfTop(of.haut);
  };

  /** @param {Agent} agent */
  const block = (agent) => {
    const created = made("li", "agent");
    created.dataset.agent = agent.agent;
    const head = made("div", "agent-entete");
    // The role's mark stands in place of its word (said on hover and to screen readers by the mark); every cook shares the cook mark.
    const name = made("h3", "agent-nom");
    const role = /** @type {import("../components/role-mark/role-mark.js").AgentRole} */ (agent.agent);
    if (AGENT_ROLES.includes(role)) name.append(roleMark(doc, role));
    else name.textContent = `${agent.agent.charAt(0).toUpperCase()}${agent.agent.slice(1)}`;
    head.append(name, made("p", "agent-role", agent.purpose));
    const doing = made("p", "agent-maintenant");
    if (agent.now.length > 0) {
      doing.append(`${NOW}: `);
      for (const [rank, work] of agent.now.entries()) {
        const said = [...(work.since === null ? [] : [`for ${since(work.since, now())}`]), ...(work.station === null ? [] : [`on ${work.station}`])].join(", ");
        doing.append(...(rank === 0 ? [] : [" · "]), link(`#${work.ticket}`, work.ticket, work.url), ...(said === "" ? [] : [` ${said}`]));
      }
    } else if (agent.closer !== undefined) doing.textContent = agent.closer.station ? (agent.closer.reason === null ? WAITING : `Cannot run: ${agent.closer.reason}`) : withoutHere();
    else doing.textContent = agent.idleSince === null ? IDLE : `${IDLE} for ${since(agent.idleSince, now())}`;
    if (agent.now.length === 0 && agent.closer === undefined && agent.idleSince !== null) doing.title = `since ${agent.idleSince}`;
    const last = agent.closer?.last;
    const lastClosing = made("p", "agent-derniere");
    if (last !== undefined && last !== null) {
      lastClosing.append("Last closing issue: ", link(`#${last.ticket}`, last.ticket, last.url), ` opened ${since(last.at, now())} ago`);
      lastClosing.title = last.at;
    } else if (agent.closer !== undefined) lastClosing.textContent = NOT_STILL("closing issue read");
    const actions = agent.actions.map((action) => {
      const line = made("li", "agent-action");
      const when = made("span", "agent-quand", `${since(action.at, now())} ago`);
      when.title = action.at;
      const role = AGENT_ROLES.find((one) => one === agent.agent);
      line.append(...(role === undefined ? [] : [roleMark(doc, role)]), link(action.words, action.ticket, action.url), when);
      return line;
    });
    const list = made("ul", "agent-actions");
    list.ariaLabel = `last actions of the ${agent.agent}`;
    list.append(...actions);
    created.append(head, doing, ...(agent.closer === undefined ? [] : [lastClosing]), actions.length === 0 ? lineEmpty(doc, NO_ACTION) : list);
    return created;
  };

  const render = () => {
    if (state === null) return void element.replaceChildren(lineEmpty(doc, READING));
    if ("ligne" in state) return void element.replaceChildren(lineError(doc, state.ligne, state.detail));
    const list = made("ul", "agents-liste");
    list.append(...state.agents.map(block));
    element.replaceChildren(...(notOpened === "" ? [] : [lineError(doc, notOpened, "only a ticket the latest reading of the agents gave opens")]), list);
  };

  /** @param {string} name */
  const read = (name) => {
    project = name;
    notOpened = "";
    const the = ++request;
    void Promise.resolve()
      .then(() => source.lire(name))
      .then(
        (readOne) => {
          if (the !== request) return;
          state = isReading(readOne) ? readOne : { ligne: UNREADABLE, detail: JSON.stringify(readOne ?? null).slice(0, 400) };
          render();
        },
        (/** @type {unknown} */ error) => {
          if (the !== request) return;
          state = { ligne: NOT_REACHED("the agents"), detail: detailOf(error) };
          render();
        },
      );
  };

  /** @param {string} name */
  const show = (name) => {
    if (name !== project) read(name);
  };

  render();
  return { element, lire: read, montrer: show };
}
