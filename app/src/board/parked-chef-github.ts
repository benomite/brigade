// Un ticket que la nouvelle cuisine parque pour le chef (runtime/src/kitchen/) : le label `parked:chef`, et un commentaire de la cuisine
// qui commence par « Parked for the chef » et dit pourquoi — le cook qui a écrit `PARK:`, le manager, ou les renvois épuisés. Sa carte de
// TODO pose ce commentaire, le dernier, tel quel ; elle n'a qu'un geste, Answer : la réponse du chef est postée sur l'issue et
// `parked:chef` retiré — le ticket retourne sur le rail (board-actions/answer-github.ts). Rien n'est lu du runtime d'avant.
import { filesAsked, withoutFilesMarker, type CardOfChef } from "./todo-github.ts";
import { LABELS } from "../../../runtime/src/shared/labels.ts";
import { readRequest, requestMarker, type DesignRequest } from "../../../runtime/src/shared/design/review-file.ts";
import { standingRequest } from "../../../runtime/src/shared/design/decisions.ts";
export const LABEL_PARKED_CHEF = LABELS.parkedChef;
export const KIND_PARKED_CHEF = "parked-chef";
// Les auteurs dont un commentaire de la cuisine se croit : la cuisine écrit avec le `gh` de sa station.
const OF_TRUST = ["OWNER", "MEMBER", "COLLABORATOR"];
// Le parcage d'un agent de la cuisine commence par son rôle : `The kitchen's manager: Parked for the chef`.
const OF_THE_KITCHEN = /^\s*(?:The kitchen's \w+: )?Parked for the chef\b/;
// Sans commentaire de la cuisine — le label posé à la main : la carte le dit, et demande quand même.
const WITHOUT_WHY = "Parked for the chef, with no kitchen comment that says why: read the issue, then answer.";
export type Comment = { id?: unknown; body?: unknown; created_at?: unknown; author_association?: unknown };

// Le dernier commentaire de la cuisine qui dit pourquoi le ticket est parqué, et quand ; nul s'il n'y en a aucun.
export function whyParked(comments: readonly Comment[]): { texte: string; le: string | null } | null {
  const said = [...comments].reverse().find(({ body, author_association }) => typeof body === "string" && OF_TRUST.includes(String(author_association)) && OF_THE_KITCHEN.test(body));
  if (said === undefined) return null;
  const the = typeof said.created_at === "string" && !Number.isNaN(Date.parse(said.created_at)) ? said.created_at : null;
  return { texte: (said.body as string).trim(), le: the };
}

// Le commentaire d'une PR que la passe approuve mais qui touche une zone à risque, ou d'une épique dont la sortie est
// celle du chef (runtime/src/chef-approval.ts, `REQUEST`) : le chef répond `merge`, et la cuisine la merge. Il dit la PR et
// ses fichiers ; sa marque, sur sa dernière ligne (la PR et l'empreinte du changement montré), ne se montre pas.
const OF_THE_RISK_ZONE = /^\s*The pass approves PR #(\d+), but /;
const MARK = /\n*<!-- brigade:merge-request [^>]*-->\s*$/;
export const isTrusted = ({ body, author_association }: Comment) => typeof body === "string" && OF_TRUST.includes(String(author_association));

// Le dernier commentaire de la cuisine qui attend le chef : la PR à merger et son texte ; nul si le dernier mot de la cuisine
// est un autre (« Parked for the chef », renvoi) ou s'il n'y en a pas.
export function riskZoneWaiting(comments: readonly Comment[]): { pr: number; texte: string } | null {
  const last = [...comments].reverse().find((one) => isTrusted(one) && (OF_THE_RISK_ZONE.test(one.body as string) || OF_THE_KITCHEN.test(one.body as string)));
  const found = last === undefined ? null : OF_THE_RISK_ZONE.exec(last.body as string);
  return found === null || last === undefined ? null : { pr: Number(found[1]), texte: (last.body as string).replace(MARK, "").trim() };
}

// A design request (spec 8.4, 8.6): the one that stands as the kitchen reads it (`standingRequest`), among trusted comments. A
// newer request to the chef replaces it. `id`: the request's comment, which an answer follows; `answer`: the latest valid answer to it.
export function designWaiting(comments: readonly Comment[]): { request: DesignRequest; reasons: string; id: number; answer: { id: number; body: string } | null } | null {
  const trusted = comments.filter(isTrusted);
  const standing = standingRequest(trusted.map(({ body }) => body as string));
  const asked = standing === null ? undefined : trusted[standing.at];
  if (standing === null || asked === undefined || typeof asked.id !== "number") return null;
  const said = standing.answer === null ? undefined : trusted[standing.answer.at];
  const reasons = (asked.body as string).split(/\r?\n/).filter((line) => line.trimEnd() !== requestMarker(standing.request)).join("\n").trim();
  return { request: standing.request, reasons, id: asked.id, answer: said === undefined || typeof said.id !== "number" ? null : { id: said.id, body: said.body as string } };
}

// When the request the card shows was posted: the last trusted kitchen comment that asks the chef — a question
// (« Parked for the chef »), a merge, a design review or a choice between sketches. A new request after a change restarts it;
// nul without one, or if GitHub gave no date.
export function askedAt(comments: readonly Comment[]): string | null {
  const last = [...comments].reverse().find((one) => isTrusted(one) && (OF_THE_RISK_ZONE.test(one.body as string) || OF_THE_KITCHEN.test(one.body as string) || readRequest(one.body as string) !== null));
  return typeof last?.created_at === "string" && !Number.isNaN(Date.parse(last.created_at)) ? last.created_at : null;
}

// La carte d'une issue `parked:chef` : ce que la cuisine en dit, ou `SANS_POURQUOI`. Une PR qui attend le chef pour une zone
// à risque a son geste : Merge. A design request has a card that only opens its view.
export function parkedChefCard(comments: readonly Comment[]): CardOfChef {
  const design = designWaiting(comments);
  if (design !== null) return { sorte: KIND_PARKED_CHEF, design: design.request.kind, texte: `${design.request.kind === "review" ? `Review the design of PR #${design.request.pr}` : "Choose a design direction"}\n${design.reasons}` };
  const risk = riskZoneWaiting(comments);
  if (risk !== null) return { sorte: KIND_PARKED_CHEF, texte: `${risk.texte}\n- [merge] Merge PR #${risk.pr}` };
  const why = whyParked(comments)?.texte;
  const asked = why === undefined ? null : filesAsked(why);
  if (why === undefined || asked === null) return { sorte: KIND_PARKED_CHEF, texte: why ?? WITHOUT_WHY };
  return { sorte: KIND_PARKED_CHEF, texte: withoutFilesMarker(why), ...asked };
}
