// The review card under « Awaiting others » (#5983): the judge is another human of the project (alice), so the card leaves the chef's TODO.
import { ecranDeReview } from "./review-commun.ts";

export const ecran = ecranDeReview("La carte de review sous « Awaiting others » (#5983) : alice juge, la carte quitte la file du chef", "captures", { qui: ["alice"], etapes: [{ cliquer: "details.autres > summary" }] });
