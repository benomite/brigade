// The app and the kitchen read the chef's answer the same way (#5129): on the same comment threads, the app says an answer is sent only
// if the kitchen reads it as the latest valid answer to the request that stands, and both readings of every thread agree. The kitchen reads
// through its own comment reading (`trustedComments`), the app through `designWaiting` and `answerDesign` on a fake GitHub.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { answerDesign } from "../../../app/src/design-review/answer-design.ts";
import { designWaiting } from "../../../app/src/board/parked-chef-github.ts";
import type { AnswerGitHub } from "../../../app/src/account/board/client.ts";
import { trustedComments } from "../../src/ticket-store/github/github.ts";
import { CHEF_CHANGE, requestBody, reviewState, SKETCHES_OPENING, sketchesState } from "../../src/shared/design/decisions.ts";
import { answerBody, readAnswer, requestMarker, type DesignAnswer, type DesignRequest, type ReviewRequest, type SketchesRequest } from "../../src/shared/design/review-file.ts";

const IMAGES = "a".repeat(64), OTHER = "b".repeat(64), HEAD = "1".repeat(40), TICKET = 41;
const review: ReviewRequest = { kind: "review", pr: 12, head: HEAD, images: IMAGES, change: "c0ffee" };
const sketches: SketchesRequest = { kind: "sketches", head: HEAD, images: IMAGES };
type Comment = { id: number; body: string; author_association: string };

const asked = (request: DesignRequest): string =>
  request.kind === "review" ? `${requestBody(request, { screens: 1, risky: [], release: false })}\n\n${requestMarker(request)}` : `${SKETCHES_OPENING}Which layout?\n\n${requestMarker(request)}`;
const approve = (text = "", over: Partial<ReviewRequest> = {}): DesignAnswer => ({ decision: "approve", pr: over.pr ?? 12, images: over.images ?? IMAGES, change: over.change ?? "c0ffee", text });
const sendBack = (text: string, over: Partial<ReviewRequest> = {}): DesignAnswer => ({ decision: "send-back", pr: over.pr ?? 12, images: over.images ?? IMAGES, change: over.change ?? "c0ffee", text });
const choose = (choice: "A" | "B" | "C", text = "", images = IMAGES): DesignAnswer => ({ decision: "choose", choice, images, text });
const others = (text: string, images = IMAGES): DesignAnswer => ({ decision: "others", images, text });

// What a reading decides, in one line: the answer the kitchen acts on, or null when it acts on none.
const said = (answer: DesignAnswer): string => (answer.decision === "approve" ? "approve" : answer.decision === "choose" ? `choose ${answer.choice}: ${answer.text}` : `${answer.decision}: ${answer.text}`);

// The kitchen, on the version it has on the branch (`current`): its comments read as it reads them, then its decision.
async function kitchenReads(thread: readonly Comment[], current: DesignRequest): Promise<string | null> {
  const gh = async () => JSON.stringify([thread.map(({ body, author_association }) => ({ user: { login: "someone" }, author_association, body }))]);
  const bodies = (await trustedComments(gh, "acme/parade", TICKET)).map(({ body }) => body);
  if (current.kind === "sketches") {
    const state = sketchesState(bodies);
    return state.kind === "chosen" ? `choose ${state.choice}: ${state.text}` : state.kind === "others" ? `others: ${state.text}` : null;
  }
  const state = reviewState(bodies, current);
  return state.kind === "approved" ? "approve" : state.kind === "send-back" ? `send-back: ${state.text}` : null;
}

// The app, on the same thread: the answer it shows as standing for that version, or null.
function appReads(thread: readonly Comment[], current: DesignRequest): string | null {
  const waiting = designWaiting(thread);
  if (waiting === null || requestMarker(waiting.request) !== requestMarker(current) || waiting.answer === null) return null;
  const answer = readAnswer(waiting.answer.body);
  return answer === null ? null : said(answer);
}

// A fake GitHub for the app: the thread, and what lands on it while the app posts (`before`: before its comment, `after`: after it).
function github(thread: Comment[], landing: { before?: string[]; after?: string[] } = {}) {
  let next = Math.max(0, ...thread.map(({ id }) => id)) + 1;
  const add = (body: string) => thread.push({ id: next++, body, author_association: "OWNER" });
  const lire = async (path: string): Promise<AnswerGitHub> => (path.startsWith(`/repos/acme/parade/issues/${TICKET}/comments`) ? { status: 200, data: thread } : { status: 404, data: null });
  const ecrire = async (method: string, _path: string, payload?: unknown): Promise<AnswerGitHub> => {
    if (method !== "POST") return { status: 200, data: [] };
    landing.before?.forEach(add);
    add((payload as { body: string }).body);
    const id = next - 1;
    landing.after?.forEach(add);
    return { status: 201, data: { id } };
  };
  return { lire, ecrire };
}

// One thread: the comments already there (an untrusted author is written `NONE: <body>`), the answer the app sends, what lands meanwhile.
type Case = { name: string; thread: string[]; answer: DesignAnswer; current: DesignRequest; landing?: { before?: string[]; after?: string[] }; expected: "sent" | "changed" };
const cases: Case[] = [
  { name: "a lone answer to the request", thread: [asked(review)], answer: approve(), current: review, expected: "sent" },
  {
    name: "invalid answers before it: no words, other images, another PR, another change, an untrusted author, a quoted marker, an agent's prefix",
    thread: [asked(review), `${answerBody(sendBack(""))}`, answerBody(approve("", { images: OTHER })), answerBody(approve("", { pr: 13 })), answerBody(approve("", { change: "dead" })), `NONE: ${answerBody(sendBack("Smaller."))}`, `> ${answerBody(sendBack("Quoted."))}`, `The kitchen's supervisor: ${answerBody(sendBack("Agent."))}`],
    answer: sendBack("Bigger title."), current: review, expected: "sent",
  },
  { name: "a marker in a comment that is not the kitchen's request is no request", thread: [asked(review), `Look at this one:\n\n${requestMarker({ ...review, images: OTHER })}`], answer: approve(), current: review, expected: "sent" },
  { name: "an answer to an older request, replaced by a newer one", thread: [asked({ ...review, images: OTHER }), asked(review)], answer: approve("", { images: OTHER }), current: review, expected: "changed" },
  { name: "a newer request posted while the chef answers", thread: [asked(review)], answer: approve(), current: { ...review, images: OTHER }, landing: { before: [asked({ ...review, images: OTHER })] }, expected: "changed" },
  { name: "the same request posted again while the chef answers: the answer counts for it", thread: [asked(review)], answer: approve(), current: review, landing: { before: [asked(review)] }, expected: "sent" },
  { name: "a refusal by the pass while the chef answers", thread: [asked(review)], answer: approve(), current: review, landing: { before: ["Sent back to a cook (try 1/3): refused by the pass: the button is gone"] }, expected: "changed" },
  { name: "an applied send-back before the answer", thread: [asked(review), answerBody(sendBack("Bigger.")), `${CHEF_CHANGE}. A cook gets its words.`], answer: approve(), current: review, expected: "changed" },
  { name: "a parking for the chef after the request", thread: [asked(review), "Parked for the chef by its cook: which wording?"], answer: approve(), current: review, expected: "changed" },
  { name: "a round of sketches after a review request", thread: [asked(review), asked(sketches)], answer: approve(), current: review, expected: "changed" },
  { name: "several answers in a row: the chef approves again after a send-back", thread: [asked(review), answerBody(approve()), answerBody(sendBack("Bigger."))], answer: approve(), current: review, expected: "sent" },
  { name: "several answers in a row: the same answer again is not posted twice", thread: [asked(review), answerBody(sendBack("Bigger.")), answerBody(approve())], answer: approve(), current: review, expected: "sent" },
  { name: "several answers in a row: another answer lands after the chef's", thread: [asked(review)], answer: approve(), current: review, landing: { after: [answerBody(sendBack("From the phone."))] }, expected: "changed" },
  { name: "sketches: a choice after an invalid one and one for older images", thread: [asked(sketches), `<!-- brigade:design-answer images=${IMAGES} decision=others -->`, answerBody(choose("A", "", OTHER))], answer: choose("B", "With a larger title"), current: sketches, expected: "sent" },
  { name: "sketches: a choice for an older round", thread: [asked({ ...sketches, images: OTHER }), asked(sketches)], answer: choose("A", "", OTHER), current: sketches, expected: "changed" },
  { name: "sketches: other sketches after a choice", thread: [asked(sketches), answerBody(choose("A"))], answer: others("Warmer colours"), current: sketches, expected: "sent" },
  { name: "sketches: a review request after the round", thread: [asked(sketches), asked(review)], answer: choose("A"), current: sketches, expected: "changed" },
];

const comments = (bodies: readonly string[]): Comment[] =>
  bodies.map((body, i) => (body.startsWith("NONE: ") ? { id: i + 1, body: body.slice(6), author_association: "NONE" } : { id: i + 1, body, author_association: "OWNER" }));

for (const one of cases) {
  test(`the app and the kitchen agree: ${one.name}`, async () => {
    const thread = comments(one.thread);
    assert.equal(appReads(thread, one.current), await kitchenReads(thread, one.current), "before the answer");
    const result = await answerDesign({ repository: "acme/parade", ticket: TICKET, answer: one.answer, client: github(thread, one.landing) });
    const kitchen = await kitchenReads(thread, one.current);
    assert.equal(appReads(thread, one.current), kitchen, "after the answer");
    // The app says sent exactly when the kitchen acts on this answer.
    assert.equal("sent" in result, kitchen === said(one.answer), JSON.stringify({ result, kitchen }));
    assert.deepEqual(result, one.expected === "sent" ? { sent: true } : { changed: true });
  });
}

test("an answer the app has already posted, and that still stands, is not posted again", async () => {
  const thread = comments([asked(review), answerBody(sendBack("Bigger.")), answerBody(approve())]);
  assert.deepEqual(await answerDesign({ repository: "acme/parade", ticket: TICKET, answer: approve(), client: github(thread) }), { sent: true });
  assert.equal(thread.length, 3);
});

// A choice already made outlives a later parking for the kitchen, which builds it; the app no longer shows the round, and an answer to it
// after the parking counts for neither.
test("a direction chosen, then a parking: the app shows no round and says changed, the kitchen keeps the choice", async () => {
  const thread = comments([asked(sketches), answerBody(choose("A", "As drawn")), "Parked for the chef by its cook: which wording?"]);
  assert.equal(designWaiting(thread), null);
  assert.deepEqual(await answerDesign({ repository: "acme/parade", ticket: TICKET, answer: others("Warmer colours"), client: github(thread) }), { changed: true });
  assert.equal(thread.length, 3);
  assert.equal(await kitchenReads(thread, sketches), "choose A: As drawn");
});

test("decisions.ts, which the app imports, imports nothing but review-file.ts", () => {
  const text = readFileSync(join(import.meta.dirname, "../../src/shared/design/decisions.ts"), "utf8");
  assert.deepEqual([...text.matchAll(/^import .* from ["']([^"']+)["']/gm)].map(([, from]) => from), ["./review-file.ts"]);
});
