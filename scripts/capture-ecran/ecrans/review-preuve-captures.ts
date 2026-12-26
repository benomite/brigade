// The review opened from its card, its proof being `captures` (#5983).
import { ecranDeReview } from "./review-commun.ts";

export const ecran = ecranDeReview("La review ouverte, preuve « captures » (#5983)", "captures", { etapes: [{ cliquer: "#rail .avis-du-todo button.recommande" }] });
