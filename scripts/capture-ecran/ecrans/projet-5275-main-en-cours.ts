// Epic #5275, « parade » : main being checked
import type { Ecran } from "./commun.ts";
import { ecranDe } from "./projet-5275.ts";

export const ecran: Ecran = ecranDe({ dit: "The top of the project, main being checked", main: "checking" });
