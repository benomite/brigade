// @ts-check
import { hourShort } from "./age-of-rail.js";
import { THIS_COMPUTER } from "../lexicon/lexicon.js";

/**
 * @param {{ createElement(tag: string): any }} doc
 * @param {string} since
 */
export function signOutsideLine(doc, since) {
  const sign = doc.createElement("p");
  sign.textContent = `offline since ${hourShort(since)}`;
  sign.className = "hors-ligne";
  sign.title = `GitHub cannot be reached from ${THIS_COMPUTER}: what is shown is the last state the app read. It is read again on its own when the network comes back.`;
  return sign;
}
