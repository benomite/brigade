// La réponse du chef à une carte du chef lue de GitHub (#2434) : un clic sur un choix, ou son
// texte, joué par l'app elle-même sur GitHub, avec le jeton du `gh` de ce poste — celui du chef. Ni box, ni tableau de la
// cuisine, ni station : GitHub est le seul état.
//
// La carte est celle que la dernière lecture porte (board/todo-github.ts, `formeDuChef`) : sa question, ses choix
// `- [<geste>] <libellé>`. La réponse se contrôle comme celle de toute carte de TODO (card-todo.ts, `reponseLue`), puis :
//   1. un commentaire est posté sur l'issue : `<!-- brigade:reponse gesture=<geste> -->`, puis le libellé du choix, ou le
//      texte du chef — il reste dans l'issue, c'est là que le cook le lit ;
//   2. le geste est joué :
//      - `resume` (un choix, ou tout texte libre) : `served-elsewhere`, `chef-todo` et `parked` retirés — le ticket reprend
//        où il était (#4129) ;
//      - `merge` : l'app n'appelle jamais le merge de GitHub (ticket 4878) : la réponse marquée `gesture=merge` part à la
//        cuisine, `parked:chef` est retiré, et c'est la cuisine qui merge la PR, si elle est encore le changement que le
//        chef a vu (runtime/src/chef-approval.ts) — l'app le dit envoyé à la cuisine, jamais mergé ;
//      - `drop` : `fire` retiré — le ticket sort du rail, son issue reste ouverte ;
//      - `close` : l'issue est fermée ;
//      - `rail` : le label `prio:N` que le libellé du choix nomme (sinon `fire`) est posé — l'issue d'un inconnu entre sur le rail.
//      - `wait` : l'issue est parquée pour un tiers (#3434, #4129) — le commentaire de parking, qui attend ce que le libellé
//        `Wait for <qui>` nomme, la question de la carte pour ce qu'il attend, la date à sept jours, puis le label
//        `parked` (vue/wait/wait-github.ts, `parquer`) ; `chef-todo` est retiré : la question attend un tiers, plus le
//        chef.
//      Chaque geste retire aussi `chef-todo`, et `parked` sauf `wait` : répondue, la question n'attend plus le chef, et le
//      ticket parqué pour lui reprend où il était (#4129).
// La carte d'un ticket que la nouvelle cuisine parque pour le chef (`parked:chef`, #4474, board/parked-chef-github.ts) n'a
// que sa réponse libre, Answer : le commentaire posté, puis `parked:chef` retiré, et rien d'autre — il retourne sur le rail.
// La carte quitte TODO à la lecture suivante : ses labels ont changé, et une question que suit une réponse n'en pose plus
// (board/set-aside-github.ts).
import { cardReadOfChef, answerRead, type Rendered } from "../card-todo.ts";
import type { MethodOfWriting } from "../priority.ts";
import type { CallGitHub, AnswerGitHub } from "../board/client.ts";
import { LABEL_PARKED_CHEF } from "../board/parked-chef-github.ts";
import type { CardOfChef, ActionOfChef } from "../board/todo-github.ts";
import { refusalOf } from "../board/client.ts";

// Le client : les lectures par le `GET` du tableau (client.ts), les écritures avec le même jeton — celui des labels de
// priorité (priority.ts, `clientDeLaPriorite`).
export type ClientOfTheAnswer = { lire: CallGitHub; ecrire: (method: MethodOfWriting, path: string, body?: unknown) => Promise<AnswerGitHub> };

// Le commentaire de la réponse : sa marque, puis le libellé du choix, ou le texte du chef.
export const commentOfAnswer = (action: ActionOfChef, saidOne: string): string => `<!-- brigade:reponse gesture=${action} -->\n${saidOne}`;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const object = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

// Le geste joué sur l'issue de `ticket` — ce qu'il dit fait, ou l'erreur de GitHub : toute réponse retire `parked:chef`, et
// le ticket retourne à la cuisine ; un `merge` n'est pas joué ici, la cuisine merge.
async function play(repository: string, ticket: number, client: ClientOfTheAnswer): Promise<string> {
  const issue = `/repos/${repository}/issues/${ticket}`;
  const withdrawn = await client.ecrire("DELETE", `${issue}/labels/${encodeURIComponent(LABEL_PARKED_CHEF)}`);
  // Une issue qui ne le porte pas : rien à retirer.
  const removed = withdrawn.status === 200 ? [`\`${LABEL_PARKED_CHEF}\``] : [];
  if (withdrawn.status !== 200 && withdrawn.status !== 404) throw refusalOf(`the removal of \`${LABEL_PARKED_CHEF}\``, withdrawn);
  return removed.length === 0 ? "nothing else to change on the issue" : `${removed.join(" and ")} removed`;
}

// La réponse du chef à la carte du chef de `ticket` — `chef`, celle que la dernière lecture porte —, jouée sur GitHub.
// Rien ne part pour une carte inconnue, changée, ni une réponse vide. Le commentaire posté, un geste que GitHub refuse se
// dit : la réponse est écrite, le geste est à faire sur GitHub.
export async function answerOnGithub({ depot: repository, ticket, chef, reponse: answer, client, maintenant: now = new Date() }: { depot: string; ticket: unknown; chef: CardOfChef | undefined; reponse: unknown; client: ClientOfTheAnswer; maintenant?: Date }): Promise<Rendered> {
  // A design request is answered through its own view (answer-design.ts), never by a free comment.
  const known = chef === undefined || chef.design !== undefined ? undefined : cardReadOfChef(chef);
  const readEntry = answerRead(known, ticket, answer);
  if ("refus" in readEntry) return readEntry;
  const chosen = "choix" in readEntry ? known?.choix[readEntry.choix - 1] : undefined;
  const action = (chosen?.suite ?? "resume") as ActionOfChef;
  let comment: number;
  try {
    const setOne = await client.ecrire("POST", `/repos/${repository}/issues/${readEntry.ticket}/comments`, { body: commentOfAnswer(action, chosen?.texte ?? ("texte" in readEntry ? readEntry.texte : "")) });
    if (setOne.status !== 201) throw refusalOf("the comment", setOne);
    const id = object(setOne.data).id;
    comment = typeof id === "number" ? id : 0;
  } catch (error) {
    return { refus: `nothing was sent: your answer was not posted on #${readEntry.ticket}`, detail: message(error) };
  }
  try {
    const done = await play(repository, readEntry.ticket, client);
    // Un merge est la réponse envoyée à la cuisine : elle seule merge, et l'app ne le dit jamais mergé.
    const said = action === "merge" ? `answer sent to the kitchen on #${readEntry.ticket} (merge): ${done}; the kitchen merges the PR if it is still the change you were shown` : `answer posted on #${readEntry.ticket} (${action}): ${done}`;
    return { repondue: true, dit: said, commentaire: comment };
  } catch (error) {
    return { refus: `your answer is posted on #${readEntry.ticket}, but its gesture (${action}) was not played — play it on GitHub`, detail: message(error) };
  }
}
