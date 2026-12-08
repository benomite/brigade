// @ts-check
/** @typedef {import("../facts.ts").Drawable} Drawable */
// Ce qu'une lecture ratée dit d'elle-même, en une ligne.
/** @param {Drawable} receivedOne */
export function reasonOfTheFailure(receivedOne) {
  if ("tableau" in receivedOne) return "";
  const said = "informe" in receivedOne ? receivedOne.informe : receivedOne.erreur;
  return said.trim().split("\n")[0] ?? "";
}
