import { reglagesDeCuisine } from "./reglages-cuisine-commun.ts";

export const ecran = reglagesDeCuisine(
  "Les réglages de cuisine de « parade » sous Settings (#5681), `design: chef` et ses dossiers d'écrans écrits",
  JSON.stringify({ design: "chef", screens: ["app/src/vue/", "app/src/colors.ts"], risk: ["runtime/src/lock/"] }),
  [],
  {},
  { calibration: { model: "claude-opus-5-5", effort: "high" }, maxRemovedLines: 400 },
);
