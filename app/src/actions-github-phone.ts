// Les gestes du chef depuis le téléphone, écrits sur GitHub même : avec le jeton du coffre du téléphone, l'app Android écrit
// sur l'issue du ticket ce que le desktop y écrit (main.ts `repondreCarte`, priority.ts `clientDeLaPriorite`), par le HTTP
// natif de Capacitor (`ecritureParCapacitor`) ; aucune station n'est jointe.
// Répondre à une carte de TODO (board-actions/answer-github.ts) : la réponse est postée en commentaire, puis son geste joué
// (`resume`, `merge`, `drop`, `close`). Une écriture refusée se dit en une ligne et n'est jamais tenue pour faite ; la lecture
// n'est relancée qu'après une écriture que GitHub a prise (`ecrit`).
import type { Rendered } from "./card-todo.ts";
import { WITHOUT_DONE } from "./actions-github.ts";
import { clientOfThePriority, type SendGitHub, type MethodOfWriting } from "./priority.ts";
import { bodyRead, type CallGitHub } from "./account/board/client.ts";
import type { BoardRead } from "./board/read.ts";
import type { CardOfChef } from "./board/todo-github.ts";
import { answerOnGithub } from "./board-actions/answer-github.ts";
import type { ToLookAt } from "../../runtime/src/shared/to-look-at.ts";
import { dismissLook, remarkOnLook } from "./board-actions/look-github.ts";
import { readDesign } from "./design-review/read-review.ts";
import { answerDesign } from "./design-review/answer-design.ts";
import type { DesignAnswer } from "../../runtime/src/shared/design/review-file.ts";
export type Options = {
  // Le jeton GitHub du chef — celui du coffre du téléphone ; nul sans lui, et GitHub dit ce qu'il refuse.
  jeton: () => Promise<string | null>;
  appeler: CallGitHub;
  envoyer: SendGitHub;
  // Ce que la dernière lecture de GitHub dit d'un projet : son dépôt, son rail et TODO lus, la carte du chef d'un ticket.
  // Rien pour un projet qu'elle ne connaît pas, ou dont le rail ne s'est pas lu.
  depot: (project: string) => string | undefined;
  dernier: (project: string) => BoardRead | undefined;
  chef: (project: string, ticket: unknown) => CardOfChef | undefined;
  ecrit?: (project: string) => void;
};

// Ce que le HTTP natif de Capacitor reçoit d'une écriture, et ce qu'il en rend : son code, son corps — un objet, ou du
// texte qu'il n'a pas lu en JSON. Il lève quand rien n'a répondu.
export type RequestNative = { url: string; method: MethodOfWriting; headers: Record<string, string>; data?: unknown };
export type AnswerNative = { status: number; data: unknown; headers?: Record<string, string> };

export function writingByCapacitor(request: (ask: RequestNative) => Promise<AnswerNative>): SendGitHub {
  return async (method, address, headers, body) => {
    const { status, data } = await request({ url: address, method: method, headers: headers, ...(body === undefined ? {} : { data: body }) });
    return { status, data: typeof data === "string" ? bodyRead(data) : data };
  };
}

const WITHOUT_REPOSITORY = (project: string) => `nothing was sent: this phone has not read which repository ${project} is — read it again`;

export function openTheActionsGitHub(options: Options) {
  const lookOf = (project: string, ticket: number) => (options.dernier(project)?.faits.toLookAt as ToLookAt[] | undefined)?.find((card) => card.ticket === ticket);
  const client = clientOfThePriority({ jeton: options.jeton, appeler: options.appeler, envoyer: options.envoyer });

  return {
    // La réponse du chef à une carte de TODO : la carte du chef que la dernière lecture porte, répondue sur son issue.
    // Toute autre carte ne se répond pas de l'app (`SANS_FAIT.carte`), sur le téléphone comme sur le desktop.
    async repondreCarte(project: string, ticket: unknown, answer: unknown): Promise<Rendered> {
      const chef = options.chef(project, ticket);
      if (chef === undefined) return { refus: WITHOUT_DONE.carte, detail: "" };
      const repository = options.depot(project);
      if (repository === undefined) return { refus: WITHOUT_REPOSITORY(project), detail: "" };
      const rendered = await answerOnGithub({ depot: repository, ticket, chef, reponse: answer, client });
      if ("repondue" in rendered) options.ecrit?.(project);
      return rendered;
    },
    // A design request: the same two functions as the desktop, with the phone's client.
    async readDesign(project: string, ticket: number) {
      const repository = options.depot(project);
      return repository === undefined ? { refused: WITHOUT_REPOSITORY(project) } : readDesign({ repository, ticket, read: options.appeler });
    },
    // A card to look at: the same two gestures as the desktop, on the card the phone's last reading carries.
    async readLook(project: string, ticket: number) {
      const repository = options.depot(project);
      const card = lookOf(project, ticket);
      return repository === undefined ? { refused: WITHOUT_REPOSITORY(project) } : card === undefined ? { refused: "this card is not on the last reading" } : readDesign({ repository, ticket, read: options.appeler, look: card });
    },
    async dismissLook(project: string, ticket: number) {
      const repository = options.depot(project);
      if (repository === undefined) return { notSent: WITHOUT_REPOSITORY(project) };
      const sent = await dismissLook({ depot: repository, card: lookOf(project, ticket), client });
      if ("sent" in sent) options.ecrit?.(project);
      return sent;
    },
    async remarkOnLook(project: string, ticket: number, remark: string) {
      const repository = options.depot(project);
      if (repository === undefined) return { notSent: WITHOUT_REPOSITORY(project) };
      const sent = await remarkOnLook({ depot: repository, card: lookOf(project, ticket), remark, client });
      if ("sent" in sent || "unknown" in sent) options.ecrit?.(project);
      return sent;
    },
    async answerDesign(project: string, ticket: number, answer: DesignAnswer) {
      const repository = options.depot(project);
      if (repository === undefined) return { notSent: WITHOUT_REPOSITORY(project) };
      const sent = await answerDesign({ repository, ticket, answer, client });
      if ("sent" in sent || "unknown" in sent) options.ecrit?.(project);
      return sent;
    },
  };
}
