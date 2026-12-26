// The review opened from its card, its proof being `sample` (#5983).
import { ecranDeReview } from "./review-commun.ts";

export const ecran = ecranDeReview("La review ouverte, preuve « sample » (#5983)", "sample", { etapes: [{ cliquer: "#rail .avis-du-todo button.recommande" }] });
