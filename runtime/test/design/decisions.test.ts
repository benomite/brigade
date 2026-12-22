// The design review's decisions (#4907, spec 8.4): what the kitchen does with a pass that approved a delivery, from the comments alone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CHEF_CHANGE, OPENING, requestBody, reviewState, SKETCHES_OPENING, sketchesState } from "../../src/shared/design/decisions.ts";
import { answerBody, requestMarker, type DesignAnswer, type ReviewRequest } from "../../src/shared/design/review-file.ts";

const IMAGES = "a".repeat(64), OTHER = "b".repeat(64), CHANGE = "c0ffee", HEAD = "1".repeat(40);
const current = { pr: 100, images: IMAGES, change: CHANGE };
const request = (over: Partial<ReviewRequest> = {}): string => {
  const one: ReviewRequest = { kind: "review", pr: 100, head: HEAD, images: IMAGES, change: CHANGE, ...over };
  return `${requestBody(one, { screens: 2, risky: ["runtime/src/a.ts"], release: false })}\n\n${requestMarker(one)}`;
};
const answer = (decision: "approve" | "send-back", over: { pr?: number; images?: string; change?: string; text?: string } = {}) =>
  answerBody({ decision, pr: over.pr ?? 100, images: over.images ?? IMAGES, change: over.change ?? CHANGE, text: over.text ?? (decision === "send-back" ? "Merge the two buttons" : "") });
const REFUSAL = "Sent back to a cook (try 1/3): refused by the pass: the button is gone";

test("reviewState: no request, a request with no answer, an approval and a send-back are its four results", () => {
  assert.deepEqual(reviewState([], current), { kind: "ask" });
  assert.deepEqual(reviewState([request()], current), { kind: "wait" });
  assert.deepEqual(reviewState([request(), answer("approve")], current), { kind: "approved", head: HEAD });
  assert.deepEqual(reviewState([request(), answer("send-back")], current), { kind: "send-back", text: "Merge the two buttons" });
});

test("reviewState: the request starts with the opening and lists every reason, its marker on its own line", () => {
  const one: ReviewRequest = { kind: "review", pr: 7, head: HEAD, images: IMAGES, change: "none" };
  const text = requestBody(one, { screens: 3, risky: ["a.ts", "b.ts"], release: true });
  assert.equal(text, "The pass approves PR #7, but it changes 3 screens, and it touches a risk zone (a.ts, b.ts), and this project's release is the chef's: it waits for the chef.");
  assert.ok(text.startsWith(`${OPENING}7, but `));
  assert.ok(!text.includes("<!--"));
  assert.equal(requestBody(one, { screens: 1, risky: [], release: false }), "The pass approves PR #7, but it changes 1 screen: it waits for the chef.");
});

test("a request with no screens says why in one line, with the proof's reason, whatever kept the screens away (#6240)", () => {
  const one: ReviewRequest = { kind: "review", pr: 75, head: HEAD, images: "none", change: "none" };
  const said = (screens: string) => requestBody(one, { screens, risky: [], release: false });
  assert.equal(said("the proof was made for 1234567890, not for abcdef0123: the pass makes it again"), "The pass approves PR #75, but it changes screens, and its captures are missing or out of date: the proof was made for 1234567890, not for abcdef0123: the pass makes it again: it waits for the chef.");
  for (const reason of ["No display to render this delivery, so no screenshot was taken; the chef checks it on screen: no\nwindow", "The proof was not made, so no screenshot was taken; the chef checks it on screen: it exited with 1:\nGodot not found", "the pass has not made the proof of this delivery"]) {
    assert.doesNotMatch(said(reason), /\n/, reason);
    assert.ok(said(reason).includes(reason.replace(/\s+/g, " ")), said(reason));
  }
});

test("reviewState: an answer before the request, or about another PR, images or change, counts for nothing", () => {
  assert.deepEqual(reviewState([answer("approve"), request()], current), { kind: "wait" });
  for (const wrong of [{ pr: 101 }, { images: OTHER }, { change: "dead" }]) assert.deepEqual(reviewState([request(), answer("approve", wrong)], current), { kind: "wait" }, JSON.stringify(wrong));
  // A request about other images or another change is not the current one: the chef is asked again.
  assert.deepEqual(reviewState([request({ images: OTHER }), answer("approve", { images: OTHER })], current), { kind: "ask" });
  assert.deepEqual(reviewState([request({ change: "dead" })], current), { kind: "ask" });
  assert.deepEqual(reviewState([request({ pr: 99 })], current), { kind: "ask" });
  // The answer of an earlier request does not carry over to a newer one.
  assert.deepEqual(reviewState([request(), answer("approve"), request()], current), { kind: "wait" });
});

test("reviewState: the latest valid answer wins, both ways", () => {
  assert.equal(reviewState([request(), answer("approve"), answer("send-back")], current).kind, "send-back");
  assert.equal(reviewState([request(), answer("send-back"), answer("approve")], current).kind, "approved");
  // A send-back with no words is no answer: the approval stands.
  assert.equal(reviewState([request(), answer("approve"), answer("send-back", { text: "" })], current).kind, "approved");
});

test("reviewState: a refusal by the pass cancels the request and its approval, the third one too; so does an applied send-back", () => {
  assert.deepEqual(reviewState([request(), answer("approve"), REFUSAL], current), { kind: "ask" });
  assert.deepEqual(reviewState([request(), answer("approve"), "Parked for the supervisor: refused 3 times. Last reason: refused by the pass: the button is gone"], current), { kind: "ask" });
  assert.deepEqual(reviewState([request(), answer("approve"), "The kitchen: refused by the pass: it misses the report"], current), { kind: "ask" });
  assert.deepEqual(reviewState([request(), answer("send-back"), `${CHEF_CHANGE}. A cook gets its words.`], current), { kind: "ask" });
  assert.deepEqual(reviewState([request(), answer("send-back"), `${CHEF_CHANGE}. Child #9 is opened for it.`, request()], current), { kind: "wait" });
});

test("reviewState: `merge`, a request that starts with merge, a gesture=merge answer and a marker after an agent's prefix never approve", () => {
  for (const said of ["merge", "Merge.", "Merge the two buttons", "<!-- brigade:reponse gesture=merge -->\nmerge", `The kitchen's supervisor: ${answer("approve")}`, ` ${answer("approve")}`]) {
    assert.deepEqual(reviewState([request(), said], current), { kind: "wait" }, said);
  }
  // A parking by an agent is a newer request to the chef: it replaces the review request (#5129).
  assert.deepEqual(reviewState([request(), `The kitchen's manager: Parked for the chef: ${answer("approve")}`], current), { kind: "ask" });
  // A request posted by an agent's gesture is not a request either.
  assert.deepEqual(reviewState([`The kitchen's supervisor: ${request()}`, answer("approve")], current), { kind: "ask" });
});

// Sketches (#4908, spec 8.6): the request, and the answers that count.
const sketchesRequest = (images = IMAGES, head = HEAD) => `${SKETCHES_OPENING}Which layout?\n\n${requestMarker({ kind: "sketches", head, images })}`;
const choose = (text = "", images = IMAGES) => answerBody({ decision: "choose", choice: "B", images, text });
const others = (text = "Warmer colours", images = IMAGES) => answerBody({ decision: "others", images, text });

test("sketchesState: none, asked, chosen with the chef's words, or others", () => {
  assert.deepEqual(sketchesState([]), { kind: "none" });
  assert.deepEqual(sketchesState([sketchesRequest()]), { kind: "asked", head: HEAD, images: IMAGES });
  assert.deepEqual(sketchesState([sketchesRequest(), choose("B, but with a larger title")]), { kind: "chosen", choice: "B", text: "B, but with a larger title" });
  assert.deepEqual(sketchesState([sketchesRequest(), others()]), { kind: "others", text: "Warmer colours" });
  assert.ok(SKETCHES_OPENING.startsWith("Parked for the chef: choose a direction. "));
});

test("sketchesState: an answer for old images, before the request, or without the chef's words for others has no effect", () => {
  assert.deepEqual(sketchesState([sketchesRequest(), choose("", OTHER)]), { kind: "asked", head: HEAD, images: IMAGES });
  assert.deepEqual(sketchesState([choose(), sketchesRequest()]), { kind: "asked", head: HEAD, images: IMAGES });
  assert.deepEqual(sketchesState([choose()]), { kind: "none" });
  assert.deepEqual(sketchesState([sketchesRequest(), `<!-- brigade:design-answer images=${IMAGES} decision=others -->`]), { kind: "asked", head: HEAD, images: IMAGES });
  // A review answer, and a request that is not the kitchen's own words, count for nothing.
  assert.deepEqual(sketchesState([sketchesRequest(), answer("approve")]), { kind: "asked", head: HEAD, images: IMAGES });
  assert.deepEqual(sketchesState([`Hello\n\n${requestMarker({ kind: "sketches", head: HEAD, images: IMAGES })}`, choose()]), { kind: "none" });
});

test("sketchesState: a new round cancels the older answer; the latest valid answer to the latest request stands", () => {
  const second = sketchesRequest(OTHER, "2".repeat(40));
  assert.deepEqual(sketchesState([sketchesRequest(), others(), second]), { kind: "asked", head: "2".repeat(40), images: OTHER });
  assert.deepEqual(sketchesState([sketchesRequest(), others(), second, choose("", IMAGES)]), { kind: "asked", head: "2".repeat(40), images: OTHER });
  assert.equal(sketchesState([sketchesRequest(), others(), second, choose("", OTHER)]).kind, "chosen");
  assert.equal(sketchesState([sketchesRequest(), choose(), others()]).kind, "others");
  const forged: DesignAnswer = { decision: "choose", choice: "A", images: IMAGES, text: "" };
  assert.equal(sketchesState([sketchesRequest(), REFUSAL, answerBody(forged)]).kind, "chosen");
});

test("the request lists every protected file, not the first five", () => {
  const one: ReviewRequest = { kind: "review", pr: 7, head: HEAD, images: IMAGES, change: "none" };
  const risky = Array.from({ length: 9 }, (_, i) => `runtime/src/file-${i}.ts`);
  const text = requestBody(one, { screens: 0, risky, release: false });
  for (const file of risky) assert.ok(text.includes(file), `${file} is missing from: ${text}`);
  assert.doesNotMatch(text, /more\)/);
});

// #5129: a newer request to the chef replaces a round still waiting, but a choice already made outlives it, closed to later answers.
test("sketchesState: a parking or a review request replaces a round still waiting, never a direction already chosen", () => {
  const parked = "Parked for the chef by its cook: which wording?";
  assert.deepEqual(sketchesState([sketchesRequest(), parked]), { kind: "none" });
  assert.deepEqual(sketchesState([sketchesRequest(), request()]), { kind: "none" });
  assert.deepEqual(sketchesState([sketchesRequest(), choose("B."), parked]), { kind: "chosen", choice: "B", text: "B." });
  assert.deepEqual(sketchesState([sketchesRequest(), choose("B."), request(), answer("approve")]), { kind: "chosen", choice: "B", text: "B." });
  assert.deepEqual(reviewState([sketchesRequest(), choose("B."), request(), answer("approve")], current), { kind: "approved", head: HEAD });
  // The round is no longer the chef's question: an answer to it after the parking does not count.
  assert.deepEqual(sketchesState([sketchesRequest(), choose("B."), parked, others()]), { kind: "chosen", choice: "B", text: "B." });
  assert.deepEqual(sketchesState([sketchesRequest(), others(), parked]), { kind: "others", text: "Warmer colours" });
});
