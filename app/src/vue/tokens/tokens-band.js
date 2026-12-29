// @ts-check

import { lineError } from "../components/line-error/line-error.js";
import { lineEmpty } from "../components/line-empty/line-empty.js";
import { READING, NOT_REACHED } from "../lexicon/lexicon.js";
import { source } from "./source.js";
import { tokensText } from "../components/tokens-by-role/tokens-text.js";
import { AGENT_ROLES, roleMark } from "../components/role-mark/role-mark.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {import("../../../../runtime/src/shared/tokens-by-role.ts").PeriodOfTokens} Period */

const REREAD_AFTER_MS = 60_000;
const TITLE = "Tokens of the project";
const UNREADABLE = "The tokens are not readable";
const PERIODS = /** @type {const} */ ([["day", "Today"], ["week", "This week"]]);
const WORK = /** @type {const} */ ([["merged", "merged"], ["sentBack", "sent back"], ["reworked", "reworked"]]);

/** @param {unknown} readOne @returns {readOne is { day: Period, week: Period }} */
const isReading = (readOne) => {
  const { day, week } = /** @type {any} */ (readOne) ?? {};
  return [day, week].every((period) => typeof period?.total === "number" && AGENT_ROLES.every((role) => typeof period.roles?.[role] === "number" && typeof period.noTicket?.[role] === "number") && WORK.every(([key]) => typeof period.work?.[key] === "number"));
};

/**
 * @param {Fabrique} doc
 * @param {{ maintenant?: () => number }} [options]
 */
export function holdTheTokensBand(doc, { maintenant: now = Date.now } = {}) {
  const element = doc.createElement("section");
  element.className = "tokens-du-projet";
  element.ariaLabel = TITLE;
  /** @type {string | undefined} */
  let project;
  let request = 0;
  let readAt = -Infinity;

  /** @param {string} tag @param {string} className @param {string} [text] */
  const made = (tag, className, text) => {
    const created = doc.createElement(tag);
    created.className = className;
    if (text !== undefined) created.textContent = text;
    return created;
  };

  /** @param {import("../components/role-mark/role-mark.js").AgentRole} role @param {number} count */
  const roleLine = (role, count) => {
    const line = made("li", "tokens-role");
    line.dataset.role = role;
    line.append(roleMark(doc, role), made("span", "tokens-role-nombre", tokensText(count)));
    return line;
  };

  /** @param {string} title @param {Period} period */
  const periodBlock = (title, period) => {
    const block = made("div", "tokens-periode");
    block.dataset.periode = title;
    const head = made("p", "tokens-total");
    head.append(made("span", "tokens-titre", title), made("strong", "tokens-nombre", `${tokensText(period.total)} tokens`));
    const bar = made("div", "tokens-barre");
    bar.role = "img";
    bar.ariaLabel = `${title}: ${tokensText(period.total)} tokens by role`;
    const roles = made("ul", "tokens-roles");
    for (const role of AGENT_ROLES) {
      const share = period.total === 0 ? 0 : (period.roles[role] / period.total) * 100;
      const piece = made("span", "tokens-part");
      piece.dataset.role = role;
      piece.style.setProperty("width", `${share}%`);
      bar.append(piece);
      roles.append(roleLine(role, period.roles[role]));
    }
    const noTicket = made("ul", "tokens-sans-ticket");
    noTicket.ariaLabel = `tokens on no ticket ${title.toLowerCase()}`;
    noTicket.append(made("li", "tokens-sans-ticket-titre", "On no ticket"));
    for (const role of AGENT_ROLES) {
      noTicket.append(roleLine(role, period.noTicket[role]));
    }
    const work = made("ul", "tokens-travail");
    work.ariaLabel = `work bought ${title.toLowerCase()}`;
    for (const [key, words] of WORK) {
      const line = made("li", "tokens-travail-ligne");
      line.dataset.travail = key;
      line.textContent = `${period.work[key]} ${words}`;
      work.append(line);
    }
    block.append(head, bar, roles, noTicket, work);
    return block;
  };

  /** @param {unknown} readOne */
  const show = (readOne) => {
    if (readOne === null) return void element.replaceChildren(lineEmpty(doc, READING));
    if (typeof readOne === "object" && "sans" in /** @type {object} */ (readOne) && typeof (/** @type {any} */ (readOne)).sans === "string") return void element.replaceChildren(lineError(doc, UNREADABLE, /** @type {any} */ (readOne).sans));
    if (!isReading(readOne)) return void element.replaceChildren(lineError(doc, UNREADABLE, JSON.stringify(readOne ?? null).slice(0, 400)));
    element.replaceChildren(...PERIODS.map(([key, title]) => periodBlock(title, readOne[key])));
  };

  /** @param {string} name */
  const read = (name) => {
    if (name === project && now() - readAt < REREAD_AFTER_MS) return;
    if (name !== project) show(null);
    project = name;
    readAt = now();
    const the = ++request;
    void Promise.resolve()
      .then(() => source.lire(name))
      .then(
        (readOne) => void (the === request && show(readOne)),
        (/** @type {unknown} */ error) => void (the === request && element.replaceChildren(lineError(doc, NOT_REACHED("the tokens"), error instanceof Error ? error.message : String(error)))),
      );
  };

  show(null);
  return { element, lire: read };
}
