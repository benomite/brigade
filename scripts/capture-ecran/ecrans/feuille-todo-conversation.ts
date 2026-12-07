import { CONVERSATIONS } from "./feuille-conversation-commun.ts";
import { ecranDeLaCarte, QUESTION } from "./todo-card-commun.ts";

export const ecran = ecranDeLaCarte({ dit: "La feuille de #12 ouverte depuis le TODO (#5403) : la carte de TODO à gauche, un fil avec le second à droite", carte: QUESTION, conversation: CONVERSATIONS.fil });
