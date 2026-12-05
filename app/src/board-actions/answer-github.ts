// La réponse du chef à une carte du chef lue de GitHub (#2434) : un clic sur un choix, ou son
// texte, joué par l'app elle-même sur GitHub, avec le jeton du `gh` de ce poste — celui du chef. Ni box, ni tableau de la
// cuisine, ni station : GitHub est le seul état.
//
// La carte est celle que la dernière lecture porte (board/todo-github.ts, `formeDuChef`) : sa question, ses choix
// `- [<geste>] <libellé>`. La réponse se contrôle comme celle de toute carte de TODO (card-todo.ts, `reponseLue`), puis :
//   1. un commentaire est posté sur l'issue : `<!-- brigade:reponse gesture=<geste> -->`, puis le libellé du choix, ou le
//      texte du chef — il reste dans l'issue, c'est là que le cook le lit ;
//   2. `parked:chef` est retiré : le ticket retourne sur le rail, et son cook lit la réponse. Un `merge` n'appelle jamais le
//      merge de GitHub (ticket 4878) : la réponse marquée `gesture=merge` part à la cuisine, qui merge la PR si elle est encore
//      le changement que le chef a vu (runtime/src/chef-approval.ts) ; l'app le dit envoyé à la cuisine, jamais mergé.
// Un échec en route ne répond jamais deux fois (spec 7.4) : si le commentaire a pu être écrit (délai dépassé, erreur 5xx, geste
// refusé), l'app relit l'issue avant de dire quoi que ce soit, et n'achève que l'étape manquante.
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

export const commentOfAnswer = (action: ActionOfChef, saidOne: string): string => `<!-- brigade:reponse gesture=${action} -->\n${saidOne}`;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const object = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

// Le geste joué sur l'issue de `ticket` — ce qu'il dit fait, ou l'erreur de GitHub : toute réponse retire `parked:chef`, et
// le ticket retourne à la cuisine ; un `merge` n'est pas joué ici, la cuisine merge.
async function play(repository: string, ticket: number, client: ClientOfTheAnswer): Promise<string> {
  const issue = `/repos/${repository}/issues/${ticket}`;
  const withdrawn = await client.ecrire("DELETE", `${issue}/labels/${encodeURIComponent(LABEL_PARKED_CHEF)}`);
  const removed = withdrawn.status === 200 ? [`\`${LABEL_PARKED_CHEF}\``] : [];
  if (withdrawn.status !== 200 && withdrawn.status !== 404) throw refusalOf(`the removal of \`${LABEL_PARKED_CHEF}\``, withdrawn);
  return removed.length === 0 ? "nothing else to change on the issue" : `${removed.join(" and ")} removed`;
}

// When the app first tried to post an answer (repository, issue, comment): a retry reads GitHub for it first (spec 7.4).
export const attempts = new Map<string, number>();
const SKEW_MS = 5 * 60_000;

// The comment of this answer since `since`: its id, 0 when none, null when GitHub could not be read.
async function findComment(repository: string, ticket: number, body: string, since: number, client: ClientOfTheAnswer): Promise<number | null> {
  const listed = await client.lire(`/repos/${repository}/issues/${ticket}/comments?per_page=100&since=${new Date(since - SKEW_MS).toISOString()}`).catch(() => undefined);
  if (listed === undefined || listed.status !== 200 || !Array.isArray(listed.data)) return null;
  const found = listed.data.map(object).find((one) => one.body === body);
  return typeof found?.id === "number" ? found.id : 0;
}

// The chef's answer to the chef card of `ticket` (`chef`, the one the last reading carries), played on GitHub. Nothing is sent for
// an unknown or changed card, or an empty answer. `incertain`: something may be written; a retry finishes only the missing step.
export async function answerOnGithub({ depot: repository, ticket, chef, reponse: answer, client }: { depot: string; ticket: unknown; chef: CardOfChef | undefined; reponse: unknown; client: ClientOfTheAnswer }): Promise<Rendered> {
  // A design request is answered through its own view (answer-design.ts), never by a free comment.
  const known = chef === undefined || chef.design !== undefined ? undefined : cardReadOfChef(chef);
  const readEntry = answerRead(known, ticket, answer);
  if ("refus" in readEntry) return readEntry;
  const chosen = "choix" in readEntry ? known?.choix[readEntry.choix - 1] : undefined;
  const action = (chosen?.suite ?? "resume") as ActionOfChef;
  const body = commentOfAnswer(action, chosen?.texte ?? ("texte" in readEntry ? readEntry.texte : ""));
  const key = `${repository}#${readEntry.ticket}\n${body}`;
  const before = attempts.get(key);
  const uncertain = (refus: string, detail: string): Rendered => ({ refus, detail, incertain: true });
  let comment = before === undefined ? 0 : await findComment(repository, readEntry.ticket, body, before, client);
  if (comment === null) return uncertain(`GitHub could not be read to check whether your answer was already posted on #${readEntry.ticket}`, "");
  if (comment === 0) {
    attempts.set(key, before ?? Date.now());
    let sent: AnswerGitHub | undefined;
    let failure = "";
    try {
      sent = await client.ecrire("POST", `/repos/${repository}/issues/${readEntry.ticket}/comments`, { body });
      if (sent.status !== 201) failure = message(refusalOf("the comment", sent));
    } catch (error) {
      failure = message(error);
    }
    if (sent?.status === 201) comment = typeof object(sent.data).id === "number" ? (object(sent.data).id as number) : 0;
    else {
      // A 4xx from GitHub writes nothing. A timeout or a 5xx may have: read before saying.
      const refused = { refus: `nothing was sent: your answer was not posted on #${readEntry.ticket}`, detail: failure };
      if (sent !== undefined && sent.status < 500) {
        attempts.delete(key);
        return refused;
      }
      const landed = await findComment(repository, readEntry.ticket, body, attempts.get(key) ?? Date.now(), client);
      if (landed === null) return uncertain(`Your answer may have been posted on #${readEntry.ticket}`, failure);
      if (landed === 0) return refused;
      comment = landed;
    }
  }
  try {
    const done = await play(repository, readEntry.ticket, client);
    attempts.delete(key);
    // A merge is the answer sent to the kitchen: only it merges, and the app never says it merged.
    const said = action === "merge" ? `answer sent to the kitchen on #${readEntry.ticket} (merge): ${done}; the kitchen merges the PR if it is still the change you were shown` : `answer posted on #${readEntry.ticket} (${action}): ${done}`;
    return { repondue: true, dit: said, commentaire: comment };
  } catch (error) {
    return uncertain(`Your answer is posted on #${readEntry.ticket}, but its gesture (${action}) was not played`, message(error));
  }
}
