// @ts-check

/** @typedef {import("../element/element.js").Fabrique} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {string} text
 * @param {any} [declencheur]
 */
export function hover(doc, text, declencheur) {
  const root = doc.createElement("span");
  root.className = "survol";
  const target = declencheur ?? doc.createElement("button");
  if (declencheur === undefined) {
    target.type = "button";
    target.className = "aide";
    target.textContent = "?";
  }
  target.ariaLabel = text;
  root.append(target);
  /** @type {any} */
  let bubble;
  const show = () => {
    if (bubble !== undefined) return;
    bubble = doc.createElement("span");
    bubble.className = "bulle";
    bubble.role = "tooltip";
    bubble.textContent = text;
    root.append(bubble);
  };
  const hide = () => {
    bubble?.remove();
    bubble = undefined;
  };
  for (const [event, action] of /** @type {const} */ ([["mouseenter", show], ["focus", show], ["mouseleave", hide], ["blur", hide]])) {
    root.addEventListener(event, action);
    target.addEventListener(event, action);
  }
  root.addEventListener("keydown", (/** @type {{ key?: string }} */ event) => {
    if (event.key === "Escape") hide();
  });
  return root;
}
