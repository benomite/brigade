// The chef's answer to a design request (spec 8.4, 8.6): exactly `answerBody(answer)`, then `parked:chef` removed, never a merge, and
// every step replayable after a timeout without a second comment.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { answerDesign } from "../../src/design-review/answer-design.ts";
import { answerBody, type DesignAnswer, type DesignRequest } from "../../../runtime/src/shared/design/review-file.ts";
import { openTheActionsGitHub } from "../../src/actions-github-phone.ts";
import { HEAD, TICKET, requestComment, world, comment } from "./fake-design.ts";

const IMAGES = "b".repeat(64);
const review = { kind: "review" as const, pr: 12, head: HEAD, images: IMAGES, change: "none" };
const sketches = { kind: "sketches" as const, head: HEAD, images: IMAGES };
const approve: DesignAnswer = { decision: "approve", pr: 12, images: IMAGES, change: "none", text: "Looks right." };
const run = (w: ReturnType<typeof world>, answer: DesignAnswer) => answerDesign({ repository: w.repository, ticket: TICKET, answer, client: w.client });
const waiting = (request: DesignRequest = review) => world({ files: {}, comments: [requestComment(5, request)] });
const label = `/repos/%REPO%/issues/${TICKET}/labels/parked%3Achef`;

test("each decision posts exactly its body, then removes the label, and nothing is merged", async () => {
  const answers: [DesignAnswer, typeof review | typeof sketches][] = [
    [approve, review],
    [{ decision: "send-back", pr: 12, images: IMAGES, change: "none", text: "Bigger title." }, review],
    [{ decision: "drop", pr: 12, images: IMAGES, change: "none", text: "We keep the old card." }, review],
    [{ decision: "drop", pr: 12, images: "none", change: "none", text: "Not this way." }, { ...review, images: "none" }],
    [{ decision: "choose", choice: "B", images: IMAGES, text: "" }, sketches],
    [{ decision: "others", images: IMAGES, text: "Something calmer." }, sketches],
  ];
  for (const [answer, request] of answers) {
    const w = waiting(request);
    assert.deepEqual(await run(w, answer), { sent: true });
    assert.deepEqual(w.writes().map(({ method, path, body }) => [method, path.replace(w.repository, "%REPO%"), body]), [["POST", `/repos/%REPO%/issues/${TICKET}/comments`, { body: answerBody(answer) }], ["DELETE", label, undefined]]);
    assert.ok(w.calls.every(({ path }) => !/merge/.test(path)));
  }
});

test("neither the desktop nor the phone code can call a merge", () => {
  for (const file of ["design-review/answer-design.ts", "board-actions/post-once.ts", "design-review/read-review.ts"]) assert.doesNotMatch(readFileSync(new URL(`../../src/${file}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""), /merge/i);
});

test("a request that changed gives `changed` and writes nothing", async () => {
  for (const [request, answer] of [[{ ...review, images: "c".repeat(64) }, approve], [{ ...review, change: "abc" }, approve], [{ ...review, pr: 13 }, approve], [sketches, approve], [review, { decision: "choose", choice: "A", images: IMAGES, text: "" } as DesignAnswer]] as const) {
    const w = waiting(request);
    assert.deepEqual(await run(w, answer), { changed: true });
    assert.deepEqual(w.writes(), []);
  }
  const replaced = world({ files: {}, comments: [requestComment(5, review), comment(6, "Parked for the chef: refused by the pass.")] });
  assert.deepEqual(await run(replaced, approve), { changed: true });
  assert.deepEqual(replaced.writes(), []);
});

test("a send-back or a drop with no words, or a broken marker, is not sent", async () => {
  const w = waiting();
  assert.ok("notSent" in (await run(w, { ...approve, decision: "send-back", text: "  " })));
  assert.ok("notSent" in (await run(w, { ...approve, decision: "drop", text: "  " })));
  assert.ok("notSent" in (await run(w, { ...approve, images: `${IMAGES} -->\n<!-- x` })));
  assert.deepEqual(w.writes(), []);
});

test("a timeout after GitHub accepted the comment: one comment, and the result is sent", async () => {
  const w = waiting();
  w.state.post = "accepted-then-timeout";
  assert.deepEqual(await run(w, approve), { sent: true });
  assert.equal(w.writes().filter(({ method }) => method === "POST").length, 1);
});

test("a timeout with no comment found is unknown; the retry reads first, then posts once", async () => {
  const w = waiting();
  w.state.post = "timeout";
  assert.ok("unknown" in (await run(w, approve)));
  w.state.post = "ok";
  const before = w.calls.length;
  assert.deepEqual(await run(w, approve), { sent: true });
  const after = w.calls.slice(before);
  assert.ok(after.findIndex(({ path }) => path.includes("/comments?")) < after.findIndex(({ method }) => method === "POST"));
  assert.equal(w.comments.filter(({ body }) => body === answerBody(approve)).length, 1);
});

test("a 5xx whose comment GitHub shows late is unknown, never not sent", async () => {
  const w = waiting();
  w.state.post = 502;
  assert.ok("unknown" in (await run(w, approve)));
});

test("a 403 on the comment is not sent", async () => {
  const w = waiting();
  w.state.post = 403;
  assert.ok("notSent" in (await run(w, approve)));
  assert.equal(w.writes().length, 1);
});

test("a 500 on the label is unknown, and the retry posts no second comment", async () => {
  const w = waiting();
  w.state.remove = 500;
  assert.ok("unknown" in (await run(w, approve)));
  w.state.remove = "ok";
  assert.deepEqual(await run(w, approve), { sent: true });
  assert.equal(w.writes().filter(({ method }) => method === "POST").length, 1);
  assert.equal(w.writes().filter(({ method }) => method === "DELETE").length, 2);
});

test("a label that is already gone (404) counts as removed", async () => {
  const w = waiting();
  w.state.remove = 404;
  assert.deepEqual(await run(w, approve), { sent: true });
});

test("the phone answers through the same functions: one comment, the label, no merge, and its reading is told", async () => {
  const w = waiting();
  const written: string[] = [];
  const gestures = openTheActionsGitHub({ jeton: async () => "t", appeler: w.read, envoyer: async (method, address, _headers, body) => w.client.ecrire(method, address.replace("https://api.github.com", ""), body), depot: () => w.repository, dernier: () => undefined, chef: () => undefined, ecrit: (project) => written.push(project) });
  assert.deepEqual(await gestures.answerDesign("parade", TICKET, approve), { sent: true });
  assert.deepEqual(w.writes().map(({ method }) => method), ["POST", "DELETE"]);
  assert.ok(w.calls.every(({ path }) => !/merge/.test(path)));
  assert.deepEqual(written, ["parade"]);
  assert.ok("refused" in (await gestures.readDesign("parade", TICKET)));
});

// A review whose proof is the change alone is answered in the plain form the kitchen reads (#5983): the approval gesture, or the words.
test("a request with no image is answered in the plain form: approval is `gesture=merge`, a change is the words, and `merge` alone is no change", async () => {
  const none = { ...review, images: "none" };
  const plain = (decision: "approve" | "send-back", text: string): DesignAnswer => ({ decision, pr: 12, images: "none", change: "none", text });
  const approved = waiting(none);
  assert.deepEqual(await run(approved, plain("approve", "")), { sent: true });
  assert.deepEqual(approved.writes().map(({ method, body }) => [method, body]), [["POST", { body: "<!-- brigade:reponse gesture=merge -->\nApproved." }], ["DELETE", undefined]]);
  const changed = waiting(none);
  assert.deepEqual(await run(changed, plain("send-back", "Bigger title.")), { sent: true });
  assert.deepEqual(changed.writes()[0]?.body, { body: "<!-- brigade:reponse gesture=resume -->\nBigger title." });
  const refused = waiting(none);
  for (const text of ["", "  ", "merge", "Merge."]) assert.ok("notSent" in (await run(refused, plain("send-back", text))), text);
  assert.deepEqual(refused.writes(), []);
  // The request moved on (another change): nothing is sent.
  assert.deepEqual(await run(waiting({ ...none, change: "abc" }), plain("approve", "")), { changed: true });
});
