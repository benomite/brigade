// The review opened from its card, its proof being `build` (#5983).
import { ecranDeReview } from "./review-commun.ts";

export const ecran = ecranDeReview("La review ouverte, preuve « build » (#5983)", "build", { etapes: [{ cliquer: "#rail .avis-du-todo button.recommande" }] });
