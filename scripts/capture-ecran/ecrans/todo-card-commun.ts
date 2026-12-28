// Ce que les captures de la carte de TODO partagent (ce fichier n'est pas un écran, #5308) : « parade », une question du chef sur #12,
// sa fiche ouverte depuis le TODO — la carte y répond —, puis un geste de la carte (une réponse, ou une demande de changement).
// Données fictives.
import { actionsOfCard } from "../../../app/src/card-actions.ts";
import type { Facts } from "../../../app/src/facts.ts";
import type { Terminal } from "../../../app/src/terminals.ts";
import { carteDe, configuration, cuisine, demarrage, type Ecran, type Etape, MAINTENANT, type Rendu } from "./commun.ts";
import type { Conversation } from "../../../app/src/card-conversations.ts";
import { PROJETS, RENDUS as FIGEES } from "./cuisine-figee.ts";
import { RENDUS as EPOPEES } from "./cuisine-epopees.ts";

const SECOND: Terminal = { id: 1, projet: "parade", genre: "second", titre: "second · claude", note: "thread resumed: yesterday's session", arrete: false };
const issue = (n: number) => `https://github.com/chef/parade/issues/${n}`;
const DEPART = (EPOPEES.parade as Rendu).facts;

export const QUESTION = { ticket: 12, titre: "Validation SIRET", url: issue(12), chef: { sorte: "product-question", texte: "Which SIRET format do we accept, with or without spaces?\n- [resume] Accept both\n- [resume] Without spaces only\n\nThe check refuses a number typed with spaces. Accepting both is the friendlier choice, and the check can strip them." } };
export const MERGE = { ticket: 12, titre: "Validation SIRET", url: issue(12), chef: { sorte: "parked-chef", texte: "The pass approves PR #34, but it touches a risk zone (runtime/src/design/chef-approval.ts, .brigade/kitchen.json): it waits for the chef to merge it.\n- [merge] Merge PR #34" } };

export const TACHE = { ticket: 12, titre: "Validation SIRET", url: issue(12), chef: { sorte: "human-task", texte: "Create the repository secret SIRET_API_KEY", tache: true as const } };

type Options = { dit: string; carte: typeof QUESTION | typeof TACHE; etapes?: Etape[]; repondre?: unknown; conversation?: Conversation; taille?: [number, number] };

export function ecranDeLaCarte({ dit, carte, etapes = [], repondre, conversation, taille = [1440, 900] }: Options): Ecran {
  const facts: Facts = { ...DEPART, attend: [carte] };
  const rendu: Rendu = { ...(FIGEES.parade as Rendu), facts, status: (EPOPEES.parade as Rendu).status };
  return {
    dit,
    largeur: taille[0],
    hauteur: taille[1],
    // La case de parade, la carte de #12 ouverte depuis le TODO, puis le geste.
    etapes: [{ cliquer: '#projets > button[title^="parade — "]' }, { cliquer: '#rail .entree-du-todo button[title^="open #12"]' }, ...etapes],
    donnees: () => ({
      maintenant: MAINTENANT,
      reponses: { demarrage: demarrage(configuration(PROJETS)), espace: [SECOND], gestesDeFiche: actionsOfCard({ ...carteDe(rendu, "parade", 12), attendu: false }), ...(repondre === undefined ? {} : { repondreCarte: repondre }), ...(conversation === undefined ? {} : { lireConversationDeCarte: conversation }) },
      envois: cuisine({ ...FIGEES, parade: rendu }, "green"),
    }),
  };
}
