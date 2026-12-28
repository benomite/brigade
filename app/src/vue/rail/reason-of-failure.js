// @ts-check
/** @typedef {import("../../facts.ts").Drawable} Drawable */
/** @param {Drawable} receivedOne */
export function reasonOfTheFailure(receivedOne) {
  if ("tableau" in receivedOne) return "";
  const said = "informe" in receivedOne ? receivedOne.informe : receivedOne.erreur;
  return said.trim().split("\n")[0] ?? "";
}
