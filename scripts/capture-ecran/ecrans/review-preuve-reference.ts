// The review opened from its card, its proof being `reference` (#5983).
import { ecranDeReview } from "./review-commun.ts";

export const ecran = ecranDeReview("La review ouverte, preuve « reference » (#5983)", "reference", { etapes: [{ cliquer: "#rail .avis-du-todo button.recommande" }] });
