// The design review as a table: from each state, what each event does. `flow.test.ts` plays every pair on the real
// `reviewState` and `sketchesState`, so the table cannot drift from the code, and `docs/design-review-flow.md` is drawn from it.
// To redraw the page after a change: node runtime/test/design/flow-model.ts > docs/design-review-flow.md
import { CHEF_CHANGE, LOOK_OPENING, lookMarker, OPENING, REFUSED, requestBody, reviewState, SKETCHES_OPENING, sketchesState } from "../../src/shared/design/decisions.ts";
import { answerBody, NO_IMAGES, requestMarker, type DesignRequest } from "../../src/shared/design/review-file.ts";
import { lookOf } from "../../../app/src/board/look-github.ts";

const IMAGES = "a".repeat(64), CHANGE = "c0ffee", HEAD = "1".repeat(40);
export const CURRENT = { pr: 100, images: IMAGES, change: CHANGE };

type Flow<State extends string, Event extends string> = {
  title: string;
  initial: State;
  // What the real code reads from the ticket's comments, as one of the states.
  read(comments: readonly string[]): State;
  // The comment each event writes.
  comment(event: Event): string;
  events: readonly Event[];
  // Every pair whose state changes; any other pair leaves the state as it is.
  moves: readonly { from: State; event: Event; to: State }[];
  // What happens next outside the comments, per state.
  then: Partial<Record<State, string>>;
};

const review = (): DesignRequest => ({ kind: "review", pr: CURRENT.pr, head: HEAD, images: IMAGES, change: CHANGE });
type ReviewEvent = "the kitchen asks the chef" | "the chef approves" | "the chef sends back, with words" | "the chef drops it, with words" | "the pass refuses" | "the kitchen applies the send-back";
type ReviewState = "ask" | "wait" | "approved" | "send-back" | "drop";
export const REVIEW: Flow<ReviewState, ReviewEvent> = {
  title: "Review of a delivery, judged by a human",
  initial: "ask",
  read: (comments) => reviewState(comments, CURRENT).kind,
  comment: (event) => {
    switch (event) {
      case "the kitchen asks the chef": return `${requestBody(review() as Extract<DesignRequest, { kind: "review" }>, { screens: 2, risky: [], release: false })}\n\n${requestMarker(review())}`;
      case "the chef approves": return answerBody({ decision: "approve", pr: CURRENT.pr, images: IMAGES, change: CHANGE, text: "" });
      case "the chef sends back, with words": return answerBody({ decision: "send-back", pr: CURRENT.pr, images: IMAGES, change: CHANGE, text: "Merge the two buttons" });
      case "the chef drops it, with words": return answerBody({ decision: "drop", pr: CURRENT.pr, images: IMAGES, change: CHANGE, text: "We keep the old card" });
      case "the pass refuses": return `Sent back to a cook (try 1/3): ${REFUSED}the button is gone`;
      case "the kitchen applies the send-back": return `${CHEF_CHANGE}. A cook gets its words.`;
    }
  },
  events: ["the kitchen asks the chef", "the chef approves", "the chef sends back, with words", "the chef drops it, with words", "the pass refuses", "the kitchen applies the send-back"],
  moves: [
    { from: "ask", event: "the kitchen asks the chef", to: "wait" },
    { from: "wait", event: "the chef approves", to: "approved" },
    { from: "wait", event: "the chef sends back, with words", to: "send-back" },
    { from: "wait", event: "the chef drops it, with words", to: "drop" },
    { from: "wait", event: "the pass refuses", to: "ask" },
    { from: "wait", event: "the kitchen applies the send-back", to: "ask" },
    { from: "approved", event: "the kitchen asks the chef", to: "wait" },
    { from: "approved", event: "the chef sends back, with words", to: "send-back" },
    { from: "approved", event: "the chef drops it, with words", to: "drop" },
    { from: "approved", event: "the pass refuses", to: "ask" },
    { from: "approved", event: "the kitchen applies the send-back", to: "ask" },
    { from: "send-back", event: "the chef approves", to: "approved" },
    { from: "send-back", event: "the chef drops it, with words", to: "drop" },
    { from: "send-back", event: "the kitchen asks the chef", to: "wait" },
    { from: "send-back", event: "the pass refuses", to: "ask" },
    { from: "send-back", event: "the kitchen applies the send-back", to: "ask" },
    { from: "drop", event: "the chef approves", to: "approved" },
    { from: "drop", event: "the chef sends back, with words", to: "send-back" },
    { from: "drop", event: "the kitchen asks the chef", to: "wait" },
    { from: "drop", event: "the pass refuses", to: "ask" },
    { from: "drop", event: "the kitchen applies the send-back", to: "ask" },
  ],
  then: { approved: "the kitchen merges the pull request", "send-back": "a cook gets the chef's words, then delivers again", drop: "the kitchen closes the ticket and its pull request, unmerged, each with the chef's words", ask: "a cook delivers captures; the pass approves; the kitchen asks again" },
};

type SketchEvent = "a cook delivers sketches" | "the chef chooses B" | "the chef asks for others, with words";
type SketchState = "none" | "asked" | "chosen" | "others";
export const SKETCHES: Flow<SketchState, SketchEvent> = {
  title: "Sketches before the code",
  initial: "none",
  read: (comments) => sketchesState(comments).kind,
  comment: (event) => {
    const request = requestMarker({ kind: "sketches", head: HEAD, images: IMAGES });
    switch (event) {
      case "a cook delivers sketches": return `${SKETCHES_OPENING}Which layout?\n\n${request}`;
      case "the chef chooses B": return answerBody({ decision: "choose", choice: "B", images: IMAGES, text: "" });
      case "the chef asks for others, with words": return answerBody({ decision: "others", images: IMAGES, text: "Try a denser one" });
    }
  },
  events: ["a cook delivers sketches", "the chef chooses B", "the chef asks for others, with words"],
  moves: [
    { from: "none", event: "a cook delivers sketches", to: "asked" },
    { from: "asked", event: "the chef chooses B", to: "chosen" },
    { from: "asked", event: "the chef asks for others, with words", to: "others" },
    { from: "chosen", event: "a cook delivers sketches", to: "asked" },
    { from: "chosen", event: "the chef asks for others, with words", to: "others" },
    { from: "others", event: "a cook delivers sketches", to: "asked" },
    { from: "others", event: "the chef chooses B", to: "chosen" },
  ],
  then: { chosen: "a cook builds that direction, deletes the sketches folder and delivers with captures: a review follows", others: "a cook draws a new round" },
};

type LookEvent = "the pass approves screens whose proof was made, and the kitchen merges" | "the pass approves a risk zone and names no leg of the lethal trifecta, and the kitchen merges" | "a comment fakes the mark";
type LookReading = "none" | "look";
export const LOOK: Flow<LookReading, LookEvent> = {
  title: "Screens whose proof was made, or a risk zone that reopens no leg of the lethal trifecta, judged by the chef: merged, then left to look at",
  initial: "none",
  read: (comments) => (lookOf(comments.map((body) => ({ body, author_association: "OWNER" }))) === null ? "none" : "look"),
  comment: (event) => {
    switch (event) {
      case "the pass approves screens whose proof was made, and the kitchen merges": return `${LOOK_OPENING}${CURRENT.pr} merged: it changes 2 screens.\n\n${lookMarker(CURRENT.pr, IMAGES)}`;
      case "the pass approves a risk zone and names no leg of the lethal trifecta, and the kitchen merges": return `${LOOK_OPENING}${CURRENT.pr} merged: it touches a risk zone (risk/a.ts), and the pass found it reopens no leg of the lethal trifecta.\n\n${lookMarker(CURRENT.pr, NO_IMAGES)}`;
      case "a comment fakes the mark": return `Look: ${lookMarker(CURRENT.pr, IMAGES)} in the middle of a text.\n\nmore`;
    }
  },
  events: ["the pass approves screens whose proof was made, and the kitchen merges", "the pass approves a risk zone and names no leg of the lethal trifecta, and the kitchen merges", "a comment fakes the mark"],
  moves: [
    { from: "none", event: "the pass approves screens whose proof was made, and the kitchen merges", to: "look" },
    { from: "none", event: "the pass approves a risk zone and names no leg of the lethal trifecta, and the kitchen merges", to: "look" },
  ],
  then: { look: "the ticket carries the label look:chef; nothing waits for the chef, who may look when able. A risk zone whose pass names a leg of the lethal trifecta, doubts one or says nothing, a release the chef holds, a proof not made or a named judge ask first, as above" },
};

export const FLOWS = [REVIEW, SKETCHES, LOOK] as const;

// The comments that reach each state, found by walking the moves from the initial state.
export function reach<State extends string, Event extends string>(flow: Flow<State, Event>): Map<State, string[]> {
  const found = new Map<State, string[]>([[flow.initial, []]]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { from, event, to } of flow.moves) {
      const comments = found.get(from);
      if (comments !== undefined && !found.has(to)) {
        found.set(to, [...comments, flow.comment(event)]);
        grew = true;
      }
    }
  }
  return found;
}

const id = (text: string) => text.replace(/[^a-z0-9]+/gi, "_");
function diagram(flow: Flow<string, string>): string {
  const lines = ["```mermaid", "stateDiagram-v2", `  [*] --> ${id(flow.initial)}`];
  for (const { from, event, to } of flow.moves) lines.push(`  ${id(from)} --> ${id(to)}: ${event}`);
  for (const [state, next] of Object.entries(flow.then)) lines.push(`  note right of ${id(state)}: ${next}`);
  return [...lines, "```"].join("\n");
}

export function page(): string {
  return [
    "# The review card, as the kitchen reads it",
    "",
    "Generated from `runtime/test/design/flow-model.ts`, which `runtime/test/design/flow.test.ts` plays on the real `reviewState` and `sketchesState`: every state against every event. After a change, redraw it with `node runtime/test/design/flow-model.ts > docs/design-review-flow.md`. There is one card for every review a human judges (the chef, or a login of the project): the review's `judge` says who is asked, its `proof` says what the card shows (the captures of a `capture` proof, or the change alone). The old kinds (a risk zone, an epic's release, a design review) are reviews read from the old keys of `.brigade/kitchen.json` and have no card of their own. The states are what the kitchen and the app read from a ticket's comments alone (`runtime/src/shared/design/decisions.ts`); an event that is not on an arrow changes nothing.",
    "",
    ...FLOWS.flatMap((flow) => [`## ${flow.title}`, "", diagram(flow as Flow<string, string>), ""]),
  ].join("\n");
}

if (import.meta.main) process.stdout.write(page());
