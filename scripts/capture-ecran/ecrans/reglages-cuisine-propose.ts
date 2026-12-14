import { reglagesDeCuisine } from "./reglages-cuisine-commun.ts";

export const ecran = reglagesDeCuisine(
  "Les réglages de cuisine de « parade » sous Settings (#5681) : `design` passé de auto à chef — la rangée garde la valeur de la branche de base et dit la pull request proposée",
  JSON.stringify({ design: "auto" }),
  [{ saisir: 'select[aria-label="design"]', texte: "chef" }],
  { changerUnReglageDeLaCuisine: { pr: "https://github.com/chef/parade/pull/42", numero: 42 } },
);
