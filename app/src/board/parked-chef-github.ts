// Un ticket que la nouvelle cuisine parque pour le chef (runtime/src/kitchen/) : le label `parked:chef`, et un commentaire de la cuisine
// qui commence par « Parked for the chef » et dit pourquoi — le cook qui a écrit `PARK:`, le manager, ou les renvois épuisés. Sa carte de
// TODO pose ce commentaire, le dernier, tel quel ; elle n'a qu'un geste, Answer : la réponse du chef est postée sur l'issue et
// `parked:chef` retiré — le ticket retourne sur le rail (board-actions/answer-github.ts). Rien n'est lu du runtime d'avant.
import { filesAsked, withoutFilesMarker, type CardOfChef } from "./todo-github.ts";
import { LABELS } from "../../../runtime/src/shared/labels.ts";
import { readRequest, type DesignRequest } from "../../../runtime/src/shared/design/review-file.ts";
import { readDiagram, type ReviewDiagram } from "../../../runtime/src/shared/design/diagram.ts";
import { OPENING, asksTheChef, standingReview } from "../../../runtime/src/shared/design/decisions.ts";
export const LABEL_PARKED_CHEF = LABELS.parkedChef;
export const KIND_PARKED_CHEF = "parked-chef";
// Les auteurs dont un commentaire de la cuisine se croit : la cuisine écrit avec le `gh` de sa station.
const OF_TRUST = ["OWNER", "MEMBER", "COLLABORATOR"];
// Le parcage d'un agent de la cuisine commence par son rôle : `The kitchen's manager: Parked for the chef`.
const OF_THE_KITCHEN = /^\s*(?:The kitchen's \w+: )?Parked for the chef\b/;
// Sans commentaire de la cuisine — le label posé à la main : la carte le dit, et demande quand même.
const WITHOUT_WHY = "Parked for the chef, with no kitchen comment that says why: read the issue, then answer.";
// Parked for the chef, but asked nothing: the kitchen's failure, said as such, and what the kitchen does next on its own.
export const NOT_ASKED = "The kitchen failed to ask you a question here: there is nothing to answer";
export const NOT_ASKED_NEXT = "The kitchen puts it back on the rail, or asks you the real question, on its own within 15 minutes";
export type Comment = { id?: unknown; body?: unknown; created_at?: unknown; author_association?: unknown };

// Le dernier commentaire de la cuisine qui dit pourquoi le ticket est parqué, et quand ; nul s'il n'y en a aucun.
export function whyParked(comments: readonly Comment[]): { texte: string; le: string | null } | null {
  const said = [...comments].reverse().find(({ body, author_association }) => typeof body === "string" && OF_TRUST.includes(String(author_association)) && OF_THE_KITCHEN.test(body));
  if (said === undefined) return null;
  const the = typeof said.created_at === "string" && !Number.isNaN(Date.parse(said.created_at)) ? said.created_at : null;
  return { texte: (said.body as string).trim(), le: the };
}

export const isTrusted = ({ body, author_association }: Comment) => typeof body === "string" && OF_TRUST.includes(String(author_association));

// A design request (spec 8.4, 8.6): the one that stands as the kitchen reads it (`standingReview`), among trusted comments. A
// newer request to the chef replaces it. `id`: the request's comment, which an answer follows; `answer`: the latest valid answer to it.
export function designWaiting(comments: readonly Comment[]): { request: DesignRequest; reasons: string; diagram: ReviewDiagram | { invalid: string } | null; id: number; answer: { id: number; body: string } | null } | null {
  const trusted = comments.filter(isTrusted);
  const standing = standingReview(trusted.map(({ body }) => body as string));
  const asked = standing === null ? undefined : trusted[standing.at];
  if (standing === null || asked === undefined) return null;
  const said = standing.answer === null ? undefined : trusted[standing.answer.at];
  const reasons = (asked.body as string).split(/\r?\n/).filter((line) => !line.trim().startsWith("<!-- brigade:")).join("\n").trim();
  return { request: standing.request, reasons, diagram: readDiagram(asked.body as string), id: typeof asked.id === "number" ? asked.id : 0, answer: said === undefined || typeof said.id !== "number" ? null : { id: said.id, body: said.body as string } };
}

// When the request the card shows was posted: the last trusted kitchen comment that asks the chef — a question
// (« Parked for the chef »), a merge, a design review or a choice between sketches. A new request after a change restarts it;
// nul without one, or if GitHub gave no date.
export function askedAt(comments: readonly Comment[]): string | null {
  const last = [...comments].reverse().find((one) => isTrusted(one) && ((one.body as string).startsWith(OPENING) || OF_THE_KITCHEN.test(one.body as string) || readRequest(one.body as string) !== null));
  return typeof last?.created_at === "string" && !Number.isNaN(Date.parse(last.created_at)) ? last.created_at : null;
}

// La carte d'une issue `parked:chef` : ce que la cuisine en dit, ou `SANS_POURQUOI`. The one request to a human judge (a review
// of a delivery, whatever its proof, in any form it was posted) has one card that only opens its view; a named judge other than the
// chef is who it waits for (`juge`).
export function parkedChefCard(comments: readonly Comment[]): CardOfChef {
  const design = designWaiting(comments);
  if (design !== null) {
    const { request } = design;
    const judge = request.kind === "review" && request.judge !== undefined && request.judge !== "chef" ? request.judge : undefined;
    return { sorte: KIND_PARKED_CHEF, design: request.kind, ...(judge === undefined ? {} : { juge: judge }), texte: `${request.kind === "review" ? `Review PR #${request.pr}` : "Choose a design direction"}\n${design.reasons}` };
  }
  if (!asksTheChef(comments.filter(isTrusted).map(({ body }) => body as string))) return { sorte: KIND_PARKED_CHEF, texte: `${NOT_ASKED}.\n${NOT_ASKED_NEXT}.`, unasked: true };
  const why = whyParked(comments)?.texte;
  const asked = why === undefined ? null : filesAsked(why);
  if (why === undefined || asked === null) return { sorte: KIND_PARKED_CHEF, texte: why ?? WITHOUT_WHY };
  return { sorte: KIND_PARKED_CHEF, texte: withoutFilesMarker(why), ...asked };
}
