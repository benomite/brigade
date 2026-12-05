// La carte de TODO de #12 quand GitHub a refusé l'écriture (#5308) : rien n'est parti, la réponse reste, « Try again » et « Change my answer ».
import { ecranDeLaCarte, QUESTION } from "./todo-card-commun.ts";

export const ecran = ecranDeLaCarte({
  dit: "La carte de TODO de #12, rien n'est parti : la réponse reste, « Try again » et « Change my answer » (#5308)",
  carte: QUESTION,
  etapes: [{ cliquer: '#feuille .choix-carte .action:first-child button' }],
  repondre: { refus: "nothing was sent: your answer was not posted on #12", detail: "GitHub refused the comment (HTTP 403)" },
});
