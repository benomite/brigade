// @ts-check
// La marque d'un rôle d'agent : une forme et une couleur, qui remplacent le mot du rôle sur chaque écran. Cinq rôles,
// chacun sa forme (un presse-papiers, une poêle, une loupe, des jumelles, un cadenas) et sa couleur, fixées ici, dans
// `role-mark.css` et dans `colors.ts` (AGENT_ROLES) : le mot reste dit, au survol et aux lecteurs d'écran. Un cook n'a
// pas de marque à lui. Ce module ne touche pas `document` : il reçoit de quoi créer un élément (un faux dans les tests).

/** @typedef {"manager" | "cook" | "pass" | "supervisor" | "closer"} AgentRole */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @type {readonly AgentRole[]} */
export const AGENT_ROLES = ["manager", "cook", "pass", "supervisor", "closer"];

// Le mot de chaque rôle : le nom accessible de la marque et son texte de survol.
/** @type {Record<AgentRole, string>} */
export const WORDS = { manager: "Manager", cook: "Cook", pass: "Pass", supervisor: "Supervisor", closer: "Closer" };

/** @param {Fabrique} doc @param {AgentRole} role */
export function roleMark(doc, role) {
  const created = doc.createElement("span");
  created.className = "role-mark";
  created.dataset.role = role;
  created.role = "img";
  created.ariaLabel = WORDS[role];
  created.title = WORDS[role];
  return created;
}
