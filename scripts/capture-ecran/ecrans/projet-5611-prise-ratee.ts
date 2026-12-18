// #5611: like projet-5580-attente, the Ready card « Login by magic link » (`try:1`) had its take fail: the kitchen's last word on
// it says why, so the card says `Take failed` and why under its title, never Cooking.
import { ecranDeParade, issue, ok } from "./espace-projet-cuisine-neuve.ts";
import { attente, OUVERTES } from "./projet-5580-attente.ts";

export const ecran = await ecranDeParade(
  "The board of « parade »: a Ready card whose take failed says `Take failed` and why under its title (#5611)",
  OUVERTES.map((ouverte) => (ouverte.number === 32 ? issue(32, "Login by magic link", ["fire", "try:1", "model:sonnet", "effort:medium"]) : ouverte)),
  (chemin) => {
    if (/\/issues\/32\/timeline/.test(chemin)) return ok([{ event: "labeled", label: { name: "fire" }, created_at: "2026-10-13T08:10:00Z" }, { event: "commented", body: "The take failed (try 1/3): the kitchen could not prepare the ticket's repository: fatal: empty string is not a valid pathspec. please use . instead if you meant to match all paths", author_association: "OWNER", created_at: "2026-10-13T09:40:00Z" }]);
    return attente(chemin);
  },
);
