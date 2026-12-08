// @ts-check
import { hourShort } from "../rail-age.js";
import { THIS_COMPUTER } from "../lexicon.js";

// Le signe de l'app hors ligne (ticket 1818), à la place de toute erreur.
/** @param {{ createElement(tag: string): any }} doc @param {string} since */
export function signOutsideLine(doc, since) {
  const sign = doc.createElement("p");
  sign.textContent = `offline since ${hourShort(since)}`;
  sign.className = "hors-ligne";
  sign.title = `GitHub cannot be reached from ${THIS_COMPUTER}: what is shown is the last state the app read. It is read again on its own when the network comes back.`;
  return sign;
}
