// The design review's decisions (spec 8.4), pure: from the trusted comments of a ticket and the version now on the branch, what the kitchen
// does with a pass that approved it. Only an answer written by the app, naming this PR, these images and this change, approves or sends back.
import { readAnswer, readRequest, type ReviewRequest } from "./review-file.ts";

// A refusal by the pass, in the kitchen's words: sent back, parked for the supervisor, or recorded on an epic. It cancels every earlier request.
export const REFUSED = "refused by the pass: ";
export const REFUSAL = /^(?:Sent back to a cook \(try \d+\/\d+\)|Parked for the supervisor: refused \d+ times\. Last reason|The kitchen): refused by the pass: /;
// What the kitchen writes once it has applied a send-back: a new request can follow only a new version.
export const CHEF_WHY = "the chef asked for a change";
export const CHEF_CHANGE = `The kitchen: ${CHEF_WHY}`;
export const OPENING = "Parked for the chef: the pass approved PR #";

export type ReviewState = { kind: "ask" } | { kind: "wait" } | { kind: "approved" } | { kind: "send-back"; text: string };

// `comments`: trusted ones only, oldest first.
export function reviewState(comments: readonly string[], current: { pr: number; images: string; change: string }): ReviewState {
  let request: ReviewRequest | null = null;
  let decision: { approve: boolean; text: string } | null = null;
  for (const body of comments) {
    const found = body.startsWith(OPENING) ? readRequest(body) : null;
    if (found?.kind === "review") [request, decision] = [found, null];
    else if (REFUSAL.test(body) || body.startsWith(CHEF_CHANGE)) request = null;
    else if (request !== null) {
      const answer = readAnswer(body);
      if (answer !== null && answer.decision !== "choose" && answer.decision !== "others" && answer.pr === request.pr && answer.images === request.images && answer.change === request.change) decision = { approve: answer.decision === "approve", text: answer.text };
    }
  }
  if (request === null || request.pr !== current.pr || request.images !== current.images || request.change !== current.change) return { kind: "ask" };
  return decision === null ? { kind: "wait" } : decision.approve ? { kind: "approved" } : { kind: "send-back", text: decision.text };
}

// The text of the request, every reason that applies; its marker goes on its own line through the `marker` of the comment gesture.
export function requestBody(request: ReviewRequest, reasons: { screens: number; risky: readonly string[]; release: boolean }): string {
  const files = reasons.risky.slice(0, 5).map((file) => file.replace(/\s+/g, " ")).join(", ");
  const why = [
    ...(reasons.screens > 0 ? [`it changes ${reasons.screens} screen${reasons.screens === 1 ? "" : "s"}`] : []),
    ...(reasons.risky.length > 0 ? [`it touches a risk zone (${files}${reasons.risky.length > 5 ? ` and ${reasons.risky.length - 5} more` : ""})`] : []),
    ...(reasons.release ? ["this project's release is the chef's"] : []),
  ];
  return `${OPENING}${request.pr}, but ${why.join(", and ")}: it waits for the chef.`;
}
