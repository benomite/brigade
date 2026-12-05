// Epic #5275, « parade » : sheet failed
import type { Ecran } from "./commun.ts";
import { ecranDe } from "./projet-5275.ts";

export const ecran: Ecran = ecranDe({ dit: "The sheet of #12 when its details could not be read", feuille: "illisible" });
