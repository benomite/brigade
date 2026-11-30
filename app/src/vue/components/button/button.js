// @ts-check
// Le bouton de l'app : une seule famille, chaque geste de chaque écran passe par ici. Quatre sortes — le recommandé,
// rempli de l'accent, un par endroit ; le secondaire ; le discret, pour renoncer, fermer, replier ; le danger, pour
// arrêter ou retirer —, en 32 px sur l'ordinateur, 44 px sur téléphone et au premier lancement (`grand`, ou
// `data-boutons="grands"`). La classe `recommande` reste sur le recommandé : c'est par elle que la vue et ses tests le
// reconnaissent. Ce module ne touche pas `document` : il reçoit de quoi créer un élément (un faux dans les tests).

/** @typedef {"recommande" | "secondaire" | "discret" | "danger"} Kind */
/** @typedef {{ createElement(balise: string): any }} Fabrique */


/** @type {readonly Kind[]} */
export const KINDS = ["recommande", "secondaire", "discret", "danger"];

// Un bouton : son libellé, son geste au clic (aucun pour un `submit`, que son formulaire écoute), sa sorte et sa taille.
// `coupe` : un libellé qui ne tient pas sur une ligne y reste, coupé d'une ellipse, entier au survol (`title`) et pour un
// lecteur d'écran (`aria-label`) — le bouton garde sa hauteur, 32 ou 44 px, quelle que soit sa longueur.
/** @param {Fabrique} doc @param {string} wording @param {(() => void) | undefined} action @param {{ sorte?: Kind, grand?: boolean, coupe?: boolean, type?: "button" | "submit" }} [options] */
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

/** @param {any} created @param {Kind} kind */
export function kindOfButton(created, kind) {
  created.dataset.bouton = kind;
  created.className = kind === "recommande" ? "recommande" : "";
}
