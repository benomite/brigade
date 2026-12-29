// @ts-check

/** @typedef {"recommande" | "secondaire" | "discret" | "danger"} Kind */
/** @typedef {{ createElement(balise: string): any }} Fabrique */

/** @type {readonly Kind[]} */
export const KINDS = ["recommande", "secondaire", "discret", "danger"];

/**
 * @param {Fabrique} doc
 * @param {string} wording
 * @param {(() => void) | undefined} action
 * @param {{ sorte?: Kind, grand?: boolean, coupe?: boolean, type?: "button" | "submit" }} [options]
 */
export function button(doc, wording, action, { sorte: kind = "secondaire", grand = false, coupe: cut = false, type = "button" } = {}) {
  const created = doc.createElement("button");
  created.type = type;
  if (cut) {
    const text = doc.createElement("span");
    text.className = "coupe";
    text.textContent = wording;
    created.append(text);
    created.title = wording;
    created.ariaLabel = wording;
  } else created.textContent = wording;
  kindOfButton(created, kind);
  if (grand) created.dataset.taille = "grand";
  if (action !== undefined) created.addEventListener("click", action);
  return created;
}

/**
 * @param {any} created
 * @param {Kind} kind
 */
export function kindOfButton(created, kind) {
  created.dataset.bouton = kind;
  created.className = kind === "recommande" ? "recommande" : "";
}
