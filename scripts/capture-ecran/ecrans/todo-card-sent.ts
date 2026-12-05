// La carte de TODO de #12 une fois la réponse postée (#5308) : un petit relevé de deux lignes.
import { ecranDeLaCarte, QUESTION } from "./todo-card-commun.ts";

export const ecran = ecranDeLaCarte({
  dit: "La carte de TODO de #12, sa réponse postée : la réponse, puis où elle en est (#5308)",
  carte: QUESTION,
  etapes: [{ cliquer: '#feuille .choix-carte .action:first-child button' }],
  repondre: { repondue: true, dit: "answer posted on #12 (resume)", commentaire: 900 },
});
