// @ts-check

import { created } from "../element/element.js";
import { AGENT_ROLES, roleMark, WORDS } from "../role-mark/role-mark.js";
import { tokensText } from "./tokens-text.js";

/** @typedef {import("../role-mark/role-mark.js").AgentRole} AgentRole */
/** @typedef {Record<AgentRole, number>} TokensByRole */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @param {TokensByRole} byRole */
const spending = (byRole) => AGENT_ROLES.filter((role) => byRole[role] > 0);

/**
 * @param {Fabrique} doc
 * @param {TokensByRole} byRole
 */
export function tokensBar(doc, byRole) {
  const bar = doc.createElement("div");
  bar.className = "tokens-bar";
  for (const role of spending(byRole)) {
    const part = doc.createElement("span");
    part.className = "tokens-bar-part";
    part.dataset.role = role;
    part.style.setProperty("flex-grow", String(byRole[role]));
    part.title = `${WORDS[role]}: ${tokensText(byRole[role])} tokens`;
    bar.append(part);
  }
  return bar;
}

/**
 * @param {Fabrique} doc
 * @param {TokensByRole} byRole
 * @param {number} total
 */
export function tokensList(doc, byRole, total) {
  const list = doc.createElement("ul");
  list.className = "tokens-list";
  for (const role of spending(byRole)) {
    const row = doc.createElement("li");
    row.append(roleMark(doc, role), created(doc, "span", WORDS[role], "tokens-role"), created(doc, "span", `${tokensText(byRole[role])} tokens`, "tokens-count mono"));
    list.append(row);
  }
  list.append(created(doc, "li", `${tokensText(total)} tokens in all`, "tokens-total"));
  return list;
}
