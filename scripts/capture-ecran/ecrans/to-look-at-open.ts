// The card « to look at », unfolded: its screen change drawn by components/screen-change/, as the design review draws it.
import type { Ecran } from "./commun.ts";
import { ecran as folded } from "./to-look-at.ts";

export const ecran: Ecran = {
  ...folded,
  dit: "The card to look at, unfolded: the merged screen before and after, side by side, as in the design review",
  etapes: [...folded.etapes, { cliquer: "#rail .a-regarder > summary" }],
};
