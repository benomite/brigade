// Epic #5275, « parade » : failed reading
import type { Ecran } from "./commun.ts";
import { ecranDe } from "./projet-5275.ts";

export const ecran: Ecran = ecranDe({ dit: "The top of the project, the last reading failed: the line is dimmed and tells the time of the last good one", ratee: true });
