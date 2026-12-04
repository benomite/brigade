// @ts-check
// Le bon de l'app : un ticket sur son papier, le même partout où un écran en montre un. Il pose le bon et sa tête : le
// numéro, puis son état dit par la pastille. Ce qui s'y ajoute reste à l'écran qui le pose ; peau : `slip.css`. Ce
// module ne touche pas `document` : il reçoit de quoi créer un élément (un faux dans les tests).

import { pill } from "../pill/pill.js";

/** @typedef {import("../pill/pill.js").State} State */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

// Le bon : un `li` sur le papier, avec sa tête — le numéro, puis la pastille de son état si le
// ticket en a un (`etat` : celui de la colonne, ou aucun ; `mot` : le mot de la file). La tête est le premier enfant du bon.
/** @param {Fabrique} doc @param {{ numero: any, mot?: string, etat?: State }} options @returns {HTMLLIElement} */
export function slip(doc, { numero: number, mot: word, etat: state }) {
  const created = doc.createElement("li");
  created.className = "bon";
  const head = doc.createElement("div");
  head.append(number);
  if (word !== undefined) head.append(pill(doc, state, word));
  created.append(head);
  return created;
}
