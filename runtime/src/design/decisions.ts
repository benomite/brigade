// The design review's decisions (spec 8.4), pure: from the trusted comments of a ticket and the version now on the branch, what the kitchen
// does with a pass that approved it. Only an answer written by the app, naming this PR, these images and this change, approves or sends back.
// The app imports this file too (#5129): it says an answer is sent only if `standingRequest` reads it as the kitchen does.
import { readAnswer, readRequest, type DesignAnswer, type DesignRequest, type ReviewRequest } from "./review-file.ts";

// A refusal by the pass, in the kitchen's words: sent back, parked for the supervisor, or recorded on an epic. It cancels every earlier request.
export const REFUSED = "refused by the pass: ";
export const REFUSAL = /^(?:Sent back to a cook \(try \d+\/\d+\)|Parked for the supervisor: refused \d+ times\. Last reason|The kitchen): refused by the pass: /;
// What the kitchen writes once it has applied a send-back: a new request can follow only a new version.
export const CHEF_WHY = "the chef asked for a change";
export const CHEF_CHANGE = `The kitchen: ${CHEF_WHY}`;
export const OPENING = "Parked for the chef: the pass approved PR #";

export type ReviewState = { kind: "ask" } | { kind: "wait" } | { kind: "approved"; head: string } | { kind: "send-back"; text: string };

// `comments`: trusted ones only, oldest first.
export function reviewState(comments: readonly string[], current: { pr: number; images: string; change: string }): ReviewState {
  const standing = standingRequest(comments);
  const request = standing?.request;
  if (request?.kind !== "review" || request.pr !== current.pr || request.images !== current.images || request.change !== current.change) return { kind: "ask" };
  const answer = standing?.answer?.value;
  return answer?.decision === "approve" ? { kind: "approved", head: request.head } : answer?.decision === "send-back" ? { kind: "send-back", text: answer.text } : { kind: "wait" };
}

// The chef's words asking for a change to this PR, whatever version they were about (captures now bad cannot be matched to their images).
export function reviewWords(comments: readonly string[], pr: number): string | undefined {
  const standing = standingRequest(comments);
  const answer = standing?.answer?.value;
  return standing?.request.kind === "review" && standing.request.pr === pr && answer?.decision === "send-back" ? answer.text : undefined;
}

// The text of the request, every reason that applies; its marker goes on its own line through the `marker` of the comment gesture.
export function requestBody(request: ReviewRequest, reasons: { screens: number; risky: readonly string[]; release: boolean }): string {
  const files = reasons.risky.map((file) => file.replace(/\s+/g, " ")).join(", ");
  const why = [
    ...(reasons.screens > 0 ? [`it changes ${reasons.screens} screen${reasons.screens === 1 ? "" : "s"}`] : []),
    ...(reasons.risky.length > 0 ? [`it touches a risk zone (${files})`] : []),
    ...(reasons.release ? ["this project's release is the chef's"] : []),
  ];
  return `${OPENING}${request.pr}, but ${why.join(", and ")}: it waits for the chef.`;
}

// A round of sketches (spec 8.6): the kitchen's request starts with these words, and only an answer naming the latest request's images counts.
export const SKETCHES_OPENING = "Parked for the chef: choose a direction. ";
export type SketchesState =
  | { kind: "none" }
  | { kind: "asked"; head: string; images: string }
  | { kind: "chosen"; choice: "A" | "B" | "C"; text: string }
  | { kind: "others"; text: string };

// `comments`: trusted ones only, oldest first. An answer before the request, or for older images, has no effect; the latest
// valid answer to the latest request stands. A choice already made outlives a newer request to the chef (#5129). It changes no try.
export function sketchesState(comments: readonly string[]): SketchesState {
  const { sketches } = readThread(comments);
  if (sketches?.request.kind !== "sketches") return { kind: "none" };
  const answer = sketches.answer?.value;
  if (answer?.decision === "choose") return { kind: "chosen", choice: answer.choice, text: answer.text };
  if (answer?.decision === "others") return { kind: "others", text: answer.text };
  return { kind: "asked", head: sketches.request.head, images: sketches.request.images };
}

// Any other request to the chef: a parking, by the kitchen or one of its agents, or a risk zone's merge request (chef-approval.ts).
const OTHER_REQUEST = /^\s*(?:(?:The kitchen's \w+: )?Parked for the chef\b|The pass approves PR #\d+, but )/;
type Standing = { request: DesignRequest; at: number; answer: { value: DesignAnswer; at: number } | null };

// The design request standing and the chef's latest valid answer to it: the one rule by which the kitchen and the app read the chef's
// answer (#5129). `comments`: trusted ones only, oldest first; `at` is an index in them. A newer request to the chef replaces the older
// one, whatever its kind, and an answer to the older one no longer counts. A refusal by the pass, or an applied send-back, ends a review
// request too; a round of sketches outlives them, since the cook builds the direction chosen. An answer counts when it names the
// request's PR, images and change (a review) or its images (sketches); the latest that does stands, an invalid one changes nothing.
export function standingRequest(comments: readonly string[]): Standing | null {
  return readThread(comments).standing;
}

// The same reading, which also keeps the latest round of sketches for the kitchen (`sketchesState`): a newer request replaces a round
// still waiting, but a round the chef already answered keeps its answer, closed to later ones, for the cook builds the direction chosen.
function readThread(comments: readonly string[]): { standing: Standing | null; sketches: Standing | null } {
  let standing: Standing | null = null, sketches: Standing | null = null;
  for (const [at, body] of comments.entries()) {
    const found = readRequest(body);
    if ((found?.kind === "review" && body.startsWith(OPENING)) || (found?.kind === "sketches" && body.startsWith(SKETCHES_OPENING))) {
      standing = { request: found, at, answer: null };
      if (found.kind === "sketches" || sketches?.answer === null) sketches = found.kind === "sketches" ? standing : null;
    } else if (OTHER_REQUEST.test(body)) {
      standing = null;
      if (sketches?.answer === null) sketches = null;
    } else if (standing?.request.kind === "review" && (REFUSAL.test(body) || body.startsWith(CHEF_CHANGE))) standing = null;
    else if (standing !== null) {
      const answer = readAnswer(body);
      if (answer !== null && answers(standing.request, answer)) standing.answer = { value: answer, at };
    }
  }
  return { standing, sketches };
}

const answers = (request: DesignRequest, answer: DesignAnswer): boolean =>
  request.kind === "review"
    ? (answer.decision === "approve" || answer.decision === "send-back") && answer.pr === request.pr && answer.images === request.images && answer.change === request.change
    : (answer.decision === "choose" || answer.decision === "others") && answer.images === request.images;
