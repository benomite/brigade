// Epic #5275, « parade » : main red
import type { Ecran } from "./commun.ts";
import { ecranDe } from "./projet-5275.ts";

export const ecran: Ecran = ecranDe({ dit: "The top of the project, main red", main: "red" });
