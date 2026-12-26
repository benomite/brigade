// The decisions on a request to a human judge (spec 8.4), pure: from a ticket's trusted comments and the version now on the branch, what the kitchen
// does with a pass that approved it. The request is one kind whatever the review (design, risk zone, an epic's release), and only an answer from
// its judge counts. The app imports this file too: it says an answer is sent only if `standingReview` reads it as the kitchen does.
import { NO_IMAGES, readAnswer, readRequest, type DesignAnswer, type DesignRequest, type ReviewRequest } from "./review-file.ts";

// A refusal by the pass, in the kitchen's words: sent back, parked for the supervisor, or recorded on an epic. It cancels every earlier request.
export const REFUSED = "refused by the pass: ";
export const REFUSAL = /^(?:Sent back to a cook \(try \d+\/\d+\)|Parked for the supervisor: refused \d+ times\. Last reason|The kitchen): refused by the pass: /;
// What the kitchen writes once it has applied a send-back: a new request can follow only a new version.
export const CHEF_WHY = "the chef asked for a change";
export const CHEF_CHANGE = `The kitchen: ${CHEF_WHY}`;
// The first words of a request name its PR (the app's card reads them); a request posted in the old design form began with OLD_OPENING.
export const OPENING = "The pass approves PR #";
const OLD_OPENING = "Parked for the chef: the pass approved PR #";
// An answer: `merge` alone (any case, a final full stop allowed), or one whose marker says `gesture=merge`; any other text asks for a change. The marker
// counts only at the very start, and its line (the app and `/brigade:todo` put it first) is not part of the text.
const ANSWER_MARKER = /^<!--\s*brigade:reponse\b([^>]*)-->[ \t]*(?:\r?\n|$)/;
export function answerOf(body: string): { approves: boolean; text: string } {
  const marker = ANSWER_MARKER.exec(body);
  const text = body.slice(marker?.[0].length ?? 0).trim();
  return { approves: /(?:^|\s)gesture=merge(?:\s|$)/.test(marker?.[1] ?? "") || /^merge\.?$/i.test(text), text };
}
// The kitchen's own comments, its agents' gestures included (`The kitchen's <role>: `): never an answer.
const KITCHEN = /^(?:The kitchen(?::|'s )|The pass approves PR #|Sent back to a cook|Parked |Already done|Merged into |Closed by the kitchen|Split by the manager into )/;
// A request posted before the marker was one: its last line carries the PR, the change shown and the commit judged (the last two may be missing).
const LEGACY_REQUEST = /^The pass approves PR #(\d+), but /;
const LEGACY_MARKER = /\n<!-- brigade:merge-request pr=(\d+) change=([0-9a-f]+|empty)(?: head=([0-9a-f]+))? -->\s*$/;

// A comment, with its author when the reader has it: a named judge's answer counts only from that login (the chef: any trusted author).
export type Said = string | { author?: string; body: string };
const bodyOf = (said: Said) => (typeof said === "string" ? said : said.body);
const fromJudge = (judge: string, said: Said) => judge === "chef" || typeof said === "string" || said.author === undefined || said.author.toLowerCase() === judge.toLowerCase();

export type ReviewState = { kind: "ask" } | { kind: "wait" } | { kind: "approved"; head: string } | { kind: "send-back"; text: string };

// `comments`: trusted ones only, oldest first.
export function reviewState(comments: readonly Said[], current: { pr: number; images: string; change: string }): ReviewState {
  const standing = standingReview(comments);
  const request = standing?.request;
  if (request?.kind !== "review" || request.pr !== current.pr || request.images !== current.images || request.change !== current.change) return { kind: "ask" };
  const answer = standing?.answer?.value;
  return answer?.decision === "approve" ? { kind: "approved", head: request.head } : answer?.decision === "send-back" ? { kind: "send-back", text: answer.text } : { kind: "wait" };
}

// The chef's words asking for a change to this PR, whatever version they were about (captures now bad cannot be matched to their images).
export function reviewWords(comments: readonly Said[], pr: number): string | undefined {
  const standing = standingReview(comments);
  const answer = standing?.answer?.value;
  return standing?.request.kind === "review" && standing.request.pr === pr && answer?.decision === "send-back" ? answer.text : undefined;
}

// The text of the request, every reason that applies; its marker goes on its own line through the `marker` of the comment gesture.
export function requestBody(request: ReviewRequest, reasons: { screens: number | string; risky: readonly string[]; release: boolean; since?: readonly string[] }): string {
  const files = reasons.risky.map((file) => file.replace(/\s+/g, " ")).join(", ");
  const why = [
    // Screens the request shows none of: why, with the proof's own reason (one line, the tool's words when it had no display), never a bare `images=none` (#6240).
    typeof reasons.screens === "string" ? `it changes screens${/^No display/.test(reasons.screens) ? " no display here could render" : /^The proof was not made/.test(reasons.screens) ? " the proof tool could not be run here" : ", and its captures are missing or out of date"}: ${reasons.screens.replace(/\s+/g, " ")}` : reasons.screens > 0 ? `it changes ${reasons.screens} screen${reasons.screens === 1 ? "" : "s"}` : "",
    reasons.risky.length > 0 ? `it touches a risk zone (${files})` : "",
    reasons.release ? "this project's release is the chef's" : "",
  ].filter(Boolean);
  const since = reasons.since?.length ? ` Changed since the version last shown: ${reasons.since.slice(0, 20).join(", ").replace(/\s+/g, " ")}.` : "";
  return `${OPENING}${request.pr}, but ${why.join(", and ")}: it waits for ${request.judge === undefined || request.judge === "chef" ? "the chef" : request.judge}.${since}`;
}

// What a request of the kitchen showed its judge (#6276): `true`, the images of the screens its delivery changes; a text, none, and why (the proof's
// reason the request gave); `null`, it is no review of screens (a risk zone, a release, or no request). The kitchen and the app count by it alike.
const UNSEEN = /^The pass approves PR #\d+, but it changes screens[^:]*: (.*?)(?:, and it touches a risk zone \(|, and this project's release is the chef's|: it waits for )/;
export const imagesOf = (body: string): true | string | null => (requestOf(body)?.kind !== "review" ? null : requestOf(body)?.images !== NO_IMAGES || (UNSEEN.exec(body)?.[1] ?? null));

// What the kitchen leaves once it merged screens whose proof was made, with no wait for the chef (#6376): a comment that starts with these words and ends with
// this marker (the images of the card come between), and the label `look:chef`. The app's card reads both.
export const LOOK_OPENING = "To look at: PR #";
export const lookMarker = (pr: number, images: string): string => `<!-- brigade:look pr=${pr} images=${images} -->`;
export type LookState = { kind: "none" } | { kind: "look"; pr: number; images: string };
// `comments`: trusted ones only, oldest first. The latest comment that is one reads; a marker anywhere else counts for nothing.
export function lookState(comments: readonly Said[]): LookState {
  for (const said of [...comments].reverse()) {
    const found = new RegExp(`^${LOOK_OPENING}(\\d+) merged[^]*\\n\\n<!-- brigade:look pr=(\\d+) images=([0-9a-f]{64}) -->\\s*$`).exec(bodyOf(said));
    if (found !== null && found[1] === found[2]) return { kind: "look", pr: Number(found[1]), images: found[3] as string };
  }
  return { kind: "none" };
}

// A round of sketches (spec 8.6): the kitchen's request starts with these words, and only an answer naming the latest request's images counts.
export const SKETCHES_OPENING = "Parked for the chef: choose a direction. ";
export type SketchesState =
  | { kind: "none" }
  | { kind: "asked"; head: string; images: string }
  | { kind: "chosen"; choice: "A" | "B" | "C"; text: string }
  | { kind: "others"; text: string };

// `comments`: trusted ones only, oldest first. An answer before the request, or for older images, has no effect; the latest
// valid answer to the latest request stands. A choice already made outlives a newer request to the chef. It changes no try.
export function sketchesState(comments: readonly Said[]): SketchesState {
  const { sketches } = readThread(comments);
  if (sketches?.request.kind !== "sketches") return { kind: "none" };
  const answer = sketches.answer?.value;
  if (answer?.decision === "choose") return { kind: "chosen", choice: answer.choice, text: answer.text };
  if (answer?.decision === "others") return { kind: "others", text: answer.text };
  return { kind: "asked", head: sketches.request.head, images: sketches.request.images };
}

// Any other request to the chef: a parking, by the kitchen or one of its agents, or a risk zone's merge request (chef-approval.ts).
export const OTHER_REQUEST = /^\s*(?:(?:The kitchen's \w+: )?Parked for the chef\b|The pass approves PR #\d+, but )/;
type Standing = { request: DesignRequest; at: number; answer: { value: DesignAnswer; at: number } | null };
// Whether a `parked:chef` ticket asks the chef anything, from its trusted comments: its last request has words after its colon; with no
// comment, the issue asks by its own text (an alert the kitchen opened). False is the kitchen's failure, never a card to answer.
const WORDED = /^\s*(?:The kitchen's \w+: )?Parked[^:\n]*:\s*\S|, but /;
export const asksTheChef = (said: readonly Said[]) => !said.length || WORDED.test(said.map(bodyOf).findLast((b) => OTHER_REQUEST.test(b)) ?? "");

// The request a comment makes, if it is one: a review (new marker, or the old design marker), a round of sketches, or a risk zone's old request.
function requestOf(body: string): DesignRequest | null {
  const found = readRequest(body);
  if (found?.kind === "review" && (body.startsWith(OPENING) || body.startsWith(OLD_OPENING))) return found;
  if (found?.kind === "sketches" && body.startsWith(SKETCHES_OPENING)) return found;
  const old = LEGACY_REQUEST.exec(body);
  if (old === null) return null;
  const marker = LEGACY_MARKER.exec(body);
  return { kind: "review", judge: "chef", pr: Number(marker?.[1] ?? old[1]), head: marker?.[3] ?? "", images: NO_IMAGES, change: marker?.[2] ?? "unknown" };
}

// The request standing and its judge's latest valid answer, the one rule by which the kitchen and the app read it. `comments`: trusted ones only,
// oldest first; `at` is an index in them. A newer request to the chef replaces the older one, whatever its kind, and an answer to the older one no
// longer counts. A refusal by the pass, or an applied send-back, ends a review request too; a round of sketches outlives them, since the cook
// builds the direction chosen. An answer counts when it comes from the judge and names the request's PR, images and change (a review) or its
// images (sketches); a request that shows no images takes a plain answer (`merge`, or words) too. The latest valid one stands.
export const standingReview = (comments: readonly Said[]): Standing | null => readThread(comments).standing;

// The same reading, which also keeps the latest round of sketches for the kitchen (`sketchesState`): a newer request replaces a round
// still waiting, but a round the chef already answered keeps its answer, closed to later ones, for the cook builds the direction chosen.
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
