// @ts-check

/** @typedef {{ createElement(balise: string): any }} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {{ texte: string, allume: boolean | undefined, libelle: string, titre?: string, actif?: boolean }} quoi
 * @param {(lit: boolean) => void} change
 */
export function toggleSwitch(doc, { texte: text, allume: lit, libelle: wording, titre: title = "", actif: active = true }, change) {
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.role = "switch";
  toggle.className = "bascule";
  toggle.ariaLabel = wording;
  toggle.disabled = lit === undefined || !active;
  if (title !== "") toggle.title = title;
  const slider = doc.createElement("span");
  slider.className = "glissiere";
  const word = doc.createElement("span");
  word.textContent = text;
  toggle.append(slider, word);
  /** @param {boolean | undefined} state */
  const set = (state) => {
    toggle.dataset.etat = state === undefined ? "inconnu" : state ? "allume" : "eteint";
    toggle.ariaChecked = state === undefined ? "mixed" : String(state);
  };
  set(lit);
  toggle.addEventListener("click", () => {
    if (lit === undefined || !active) return;
    lit = !lit;
    set(lit);
    change(lit);
  });
  return toggle;
}
