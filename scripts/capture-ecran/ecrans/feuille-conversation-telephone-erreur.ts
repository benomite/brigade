import { CONVERSATIONS } from "./feuille-conversation-commun.ts";
import { ecranDeLaCarte, QUESTION } from "./todo-card-commun.ts";

export const ecran = ecranDeLaCarte({ dit: "La feuille de #12 sur un téléphone (#5403) : la conversation avec le second, état « erreur »", carte: QUESTION, conversation: CONVERSATIONS.erreur, taille: [390, 844] });
