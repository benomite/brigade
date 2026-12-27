import { NO_IMAGES, readAnswer, readRequest, type DesignAnswer, type DesignRequest, type ReviewRequest } from "./review-file.ts";

export const REFUSED = "refused by the pass: ";
export const REFUSAL = /^(?:Sent back to a cook \(try \d+\/\d+\)|Parked for the supervisor: refused \d+ times\. Last reason|The kitchen): refused by the pass: /;
export const CHEF_WHY = "the chef asked for a change";
export const CHEF_CHANGE = `The kitchen: ${CHEF_WHY}`;
export const OPENING = "The pass approves PR #";
const OLD_OPENING = "Parked for the chef: the pass approved PR #";
const ANSWER_MARKER = /^<!--\s*brigade:reponse\b([^>]*)-->[ \t]*(?:\r?\n|$)/;
export function answerOf(body: string): { approves: boolean; text: string } {
  const marker = ANSWER_MARKER.exec(body);
  const text = body.slice(marker?.[0].length ?? 0).trim();
  return { approves: /(?:^|\s)gesture=merge(?:\s|$)/.test(marker?.[1] ?? "") || /^merge\.?$/i.test(text), text };
}
const KITCHEN = /^(?:The kitchen(?::|'s )|The pass approves PR #|Sent back to a cook|Parked |Already done|Merged into |Closed by the kitchen|Split by the manager into )/;
const LEGACY_REQUEST = /^The pass approves PR #(\d+), but /;
const LEGACY_MARKER = /\n<!-- brigade:merge-request pr=(\d+) change=([0-9a-f]+|empty)(?: head=([0-9a-f]+))? -->\s*$/;

export type Said = string | { author?: string; body: string };
const bodyOf = (said: Said) => (typeof said === "string" ? said : said.body);
const fromJudge = (judge: string, said: Said) => judge === "chef" || typeof said === "string" || said.author === undefined || said.author.toLowerCase() === judge.toLowerCase();

export type ReviewState = { kind: "ask" } | { kind: "wait" } | { kind: "approved"; head: string } | { kind: "send-back"; text: string };

export function reviewState(comments: readonly Said[], current: { pr: number; images: string; change: string }): ReviewState {
  const standing = standingReview(comments);
  const request = standing?.request;
  if (request?.kind !== "review" || request.pr !== current.pr || request.images !== current.images || request.change !== current.change) return { kind: "ask" };
  const answer = standing?.answer?.value;
  return answer?.decision === "approve" ? { kind: "approved", head: request.head } : answer?.decision === "send-back" ? { kind: "send-back", text: answer.text } : { kind: "wait" };
}

export function reviewWords(comments: readonly Said[], pr: number): string | undefined {
  const standing = standingReview(comments);
  const answer = standing?.answer?.value;
  return standing?.request.kind === "review" && standing.request.pr === pr && answer?.decision === "send-back" ? answer.text : undefined;
}

export function requestBody(request: ReviewRequest, reasons: { screens: number | string; risky: readonly string[]; release: boolean; since?: readonly string[]; leg?: string | null }): string {
  const files = reasons.risky.map((file) => file.replace(/\s+/g, " ")).join(", ");
  const why = [
    typeof reasons.screens === "string" ? `it changes screens${/^No display/.test(reasons.screens) ? " no display here could render" : /^The proof was not made/.test(reasons.screens) ? " the proof tool could not be run here" : ", and its captures are missing or out of date"}: ${reasons.screens.replace(/\s+/g, " ")}` : reasons.screens > 0 ? `it changes ${reasons.screens} screen${reasons.screens === 1 ? "" : "s"}` : "",
    reasons.risky.length > 0 ? `it touches a risk zone (${files})${reasons.leg ? ` and a leg of the lethal trifecta (${reasons.leg})` : ""}` : "",
    reasons.release ? "this project's release is the chef's" : "",
  ].filter(Boolean);
  const since = reasons.since?.length ? ` Changed since the version last shown: ${reasons.since.slice(0, 20).join(", ").replace(/\s+/g, " ")}.` : "";
  return `${OPENING}${request.pr}, but ${why.join(", and ")}: it waits for ${request.judge === undefined || request.judge === "chef" ? "the chef" : request.judge}.${since}`;
}

const UNSEEN = /^The pass approves PR #\d+, but it changes screens[^:]*: (.*?)(?:, and it touches a risk zone \(|, and this project's release is the chef's|: it waits for )/;
export const imagesOf = (body: string): true | string | null => (requestOf(body)?.kind !== "review" ? null : requestOf(body)?.images !== NO_IMAGES || (UNSEEN.exec(body)?.[1] ?? null));

export const LOOK_OPENING = "To look at: PR #";
export const TRIFECTA_UNSAID = "the pass did not say it touches none";
export const lookMarker = (pr: number, images: string): string => `<!-- brigade:look pr=${pr} images=${images} -->`;
export const SKETCHES_OPENING = "Parked for the chef: choose a direction. ";
export type SketchesState =
  | { kind: "none" }
  | { kind: "asked"; head: string; images: string }
  | { kind: "chosen"; choice: "A" | "B" | "C"; text: string }
  | { kind: "others"; text: string };

export function sketchesState(comments: readonly Said[]): SketchesState {
  const { sketches } = readThread(comments);
  if (sketches?.request.kind !== "sketches") return { kind: "none" };
  const answer = sketches.answer?.value;
  if (answer?.decision === "choose") return { kind: "chosen", choice: answer.choice, text: answer.text };
  if (answer?.decision === "others") return { kind: "others", text: answer.text };
  return { kind: "asked", head: sketches.request.head, images: sketches.request.images };
}

export const OTHER_REQUEST = /^\s*(?:(?:The kitchen's \w+: )?Parked for the chef\b|The pass approves PR #\d+, but )/;
type Standing = { request: DesignRequest; at: number; answer: { value: DesignAnswer; at: number } | null };
const WORDED = /^\s*(?:The kitchen's \w+: )?Parked[^:\n]*:\s*\S|, but /;
export const asksTheChef = (said: readonly Said[]) => !said.length || WORDED.test(said.map(bodyOf).findLast((b) => OTHER_REQUEST.test(b)) ?? "");

function requestOf(body: string): DesignRequest | null {
  const found = readRequest(body);
  if (found?.kind === "review" && (body.startsWith(OPENING) || body.startsWith(OLD_OPENING))) return found;
  if (found?.kind === "sketches" && body.startsWith(SKETCHES_OPENING)) return found;
  const old = LEGACY_REQUEST.exec(body);
  if (old === null) return null;
  const marker = LEGACY_MARKER.exec(body);
  return { kind: "review", judge: "chef", pr: Number(marker?.[1] ?? old[1]), head: marker?.[3] ?? "", images: NO_IMAGES, change: marker?.[2] ?? "unknown" };
}

export const standingReview = (comments: readonly Said[]): Standing | null => readThread(comments).standing;

function readThread(comments: readonly Said[]): { standing: Standing | null; sketches: Standing | null } {
  let standing: Standing | null = null, sketches: Standing | null = null;
  for (const [at, said] of comments.entries()) {
    const body = bodyOf(said), found = requestOf(body);
    if (found !== null) {
      standing = { request: found, at, answer: null };
      if (found.kind === "sketches" || sketches?.answer === null) sketches = found.kind === "sketches" ? standing : null;
    } else if (OTHER_REQUEST.test(body)) {
      standing = null;
      if (sketches?.answer === null) sketches = null;
    } else if (standing?.request.kind === "review" && (REFUSAL.test(body) || body.startsWith(CHEF_CHANGE))) standing = null;
    else if (standing !== null) {
      const answer = answerFrom(standing.request, said);
      if (answer !== null) standing.answer = { value: answer, at };
    }
  }
  return { standing, sketches };
}

function answerFrom(request: DesignRequest, said: Said): DesignAnswer | null {
  const body = bodyOf(said);
  if (request.kind === "review" && !fromJudge(request.judge ?? "chef", said)) return null;
  const marked = readAnswer(body);
  if (marked !== null) return answers(request, marked) ? marked : null;
  if (request.kind !== "review" || request.images !== NO_IMAGES || body.startsWith("<!-- brigade:design-answer") || (!ANSWER_MARKER.test(body) && KITCHEN.test(body))) return null;
  const { approves, text } = answerOf(body);
  return approves || text !== "" ? { decision: approves ? "approve" : "send-back", pr: request.pr, images: request.images, change: request.change, text } : null;
}

const answers = (request: DesignRequest, answer: DesignAnswer): boolean =>
  request.kind === "review"
    ? (answer.decision === "approve" || answer.decision === "send-back") && answer.pr === request.pr && answer.images === request.images && answer.change === request.change
    : (answer.decision === "choose" || answer.decision === "others") && answer.images === request.images;
