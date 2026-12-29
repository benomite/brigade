// @ts-check

/** @typedef {"manager" | "cook" | "pass" | "supervisor" | "closer"} AgentRole */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @type {readonly AgentRole[]} */
export const AGENT_ROLES = ["manager", "cook", "pass", "supervisor", "closer"];

/** @type {Record<AgentRole, string>} */
export const WORDS = { manager: "Manager", cook: "Cook", pass: "Pass", supervisor: "Supervisor", closer: "Closer" };

/**
 * @param {Fabrique} doc
 * @param {AgentRole} role
 */
export function roleMark(doc, role) {
  const created = doc.createElement("span");
  created.className = "role-mark";
  created.dataset.role = role;
  created.role = "img";
  created.ariaLabel = WORDS[role];
  created.title = WORDS[role];
  return created;
}
