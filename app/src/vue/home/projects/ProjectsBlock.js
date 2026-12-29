// @ts-check

/** @typedef {import("../../components/element/element.js").Fabrique} Fabrique */

export const TITLE = "Projects";

/**
 * @param {Fabrique} doc
 * @param {any} content
 */
export function setBlockOfProjects(doc, content) {
  const root = doc.createElement("section");
  root.id = "accueil-bloc-projets";
  root.className = "bloc-de-l-accueil";
  root.ariaLabel = TITLE;
  const header = doc.createElement("div");
  header.className = "entete-du-bloc";
  const title = doc.createElement("h2");
  title.textContent = TITLE;
  const addition = doc.createElement("span");
  addition.className = "ajout-de-projet";
  header.append(title, addition);
  root.append(header, content);
  return root;
}

/**
 * @param {any} root
 * @param {any} [button]
 */
export function setAddition(root, button) {
  root.children[0].children[1].replaceChildren(...(button === undefined ? [] : [button]));
}
