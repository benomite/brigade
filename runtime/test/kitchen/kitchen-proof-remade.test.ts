// A review card the chef got without screens is made again (split from kitchen-design-review.test.ts, #6315).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { fakeGh, origin, sh, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { answerBody, readRequest, type ReviewRequest } from "../../src/shared/design/review-file.ts";
import { designKitchen, PNG_HEADER } from "../support/kitchen-scenes.ts";
import type { ProofRun } from "../../src/design/proof.ts";
// The design review's request, approval and send-back (#4907).
const OPENING = "The pass approves PR #";
const designRequests = (ticket: FakeIssue) => ticket.comments.filter((body) => body.startsWith(OPENING));
const lastRequest = (ticket: FakeIssue) => [...ticket.comments].reverse().map(readRequest).find((one) => one?.kind === "review") as ReviewRequest;
const waitsForChef = (ticket: FakeIssue) => ticket.labels.includes("parked:chef") && ticket.labels.includes("approved");
// What the app does: the answer, then `parked:chef` lifted.
function chefAnswers(ticket: FakeIssue, decision: "approve" | "send-back", text = "") {
  const request = lastRequest(ticket);
  ticket.comments.push(answerBody({ decision, pr: request.pr, images: request.images, change: request.change, text }));
  ticket.labels = ticket.labels.filter((label) => label !== "parked:chef");
}
const PROTECTED = 'mkdir -p protected; echo one > protected/a.txt; git add protected;';
const mergedAt = (k: { fake: ReturnType<typeof fakeGh> }) => k.fake.prs[0]?.merged === true;
// A commit on the delivery's branch, as the chef would see it change after answering.
function moveBranch(k: { seed: string }, files: Record<string, string | Buffer>) {
  sh(k.seed, "fetch", "-q", "origin");
  sh(k.seed, "checkout", "-q", "-B", "moved", "origin/cook/1-github");
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(k.seed, name, ".."), { recursive: true });
    writeFileSync(join(k.seed, name), content);
  }
  sh(k.seed, "add", "-A");
  sh(k.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "moved");
  sh(k.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
}

function switchedTool(mode: { now: "old" | "draws" | "base-fails" | "no-display" }) {
  const runs: string[] = [];
  const proof: ProofRun = async (folder) => {
    const out = join(folder, ".brigade-proof"), base = basename(folder).startsWith("base-");
    runs.push(`${mode.now}:${base ? "base" : "head"}`);
    mkdirSync(out, { recursive: true });
    if (mode.now === "old") return writeFileSync(join(out, "no-display.txt"), "the proof tool failed on the base: it exited with 1: Godot not found"), null;
    if (mode.now === "no-display") return writeFileSync(join(out, "no-display.txt"), "no GPU here"), null;
    if (mode.now === "base-fails" && base) return "it exited with 1: Godot not found";
    const file = join(folder, "feature.txt");
    writeFileSync(join(out, "feature.png"), Buffer.concat([PNG_HEADER, existsSync(file) ? readFileSync(file) : Buffer.alloc(0)]));
    return null;
  };
  return { proof, runs };
}
const reviewOf = (k: { root: string }) => JSON.parse(sh(join(k.root, "origin.git"), "show", "refs/brigade/proof/1:docs/captures/1/review.json"));

test("a card the chef got without screens because the proof tool failed on the base goes back to the pass with no gesture: its proof is made again, the chef is asked again with the before and after images, and nothing merges (#6126)", async () => {
  const mode = { now: "old" as "old" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  // The tool is repaired once the pass judges the delivery without screens: the card reaches the chef as it did before #6116.
  await turnsUntil(() => k.passes() === 1, k.kitchen.turn);
  mode.now = "draws";
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(designRequests(k.ticket).length, 2, k.ticket.comments.join("\n---\n"));
  assert.match(designRequests(k.ticket)[0] as string, /no display here could render: No display to render this delivery.*the proof tool failed on the base: it exited with 1: Godot not found/);
  assert.match(designRequests(k.ticket)[1] as string, /^The pass approves PR #100, but it changes 1 screen: it waits for the chef\./);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
  const review = reviewOf(k);
  assert.deepEqual(review.screens.map((one: { before: string; after: string }) => [one.before, one.after]), [["feature-before.png", "feature-after.png"]]);
  assert.equal(review.reason, undefined);
  assert.ok(waitsForChef(k.ticket) && !mergedAt(k), k.lines.join("\n"));
  assert.equal(k.passes(), 2, "the pass judges it again, with its screens");
  assert.deepEqual(tool.runs.filter((run) => run.startsWith("draws")), ["draws:base", "draws:head"], "made again once");
  // Approved on the new request, it merges.
  chefAnswers(k.ticket, "approve");
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(mergedAt(k), true, k.lines.join("\n"));
});

test("a card the chef got without screens in today's words (the proof was not made, the tool fails on the base) goes back to the pass once the tool works again, and comes back with its screens (#6227)", async () => {
  const mode = { now: "old" as "old" | "base-fails" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => k.passes() === 1, k.kitchen.turn);
  mode.now = "base-fails";
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(designRequests(k.ticket).length, 2, "a tool still failing on the same base is not tried every turn");
  assert.equal(reviewOf(k).screens.length, 0);
  assert.match(reviewOf(k).reason, /^The proof was not made, .*the proof tool “capture” fails on the base: /);
  // The repair is merged: the base moves, and the tool works.
  const origin = join(k.root, "origin.git"), tip = sh(origin, "rev-parse", "refs/heads/main").trim();
  sh(origin, "update-ref", "refs/heads/main", sh(origin, "-c", "user.name=t", "-c", "user.email=t@t", "commit-tree", `${tip}^{tree}`, "-p", tip, "-m", "repair").trim());
  mode.now = "draws";
  await turnsUntil(() => designRequests(k.ticket).length === 3, k.kitchen.turn);
  assert.deepEqual(reviewOf(k).screens.map((one: { before: string; after: string }) => [one.before, one.after]), [["feature-before.png", "feature-after.png"]]);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
});

test("a card whose proof still cannot be made is asked again of the chef, saying the proof was not made and why, never «no display»; its tool is repaired on the rail and it is tried once (#6126, #6127, #6166)", async () => {
  const mode = { now: "old" as "old" | "base-fails" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => k.passes() === 1, k.kitchen.turn);
  mode.now = "base-fails";
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  const repair = [...k.fake.issues.values()].find((one) => one.labels.includes("proof-repair"));
  assert.ok(repair !== undefined, k.lines.join("\n"));
  assert.deepEqual(k.ticket.blockedBy ?? [], [], "nothing holds the delivery for its repair");
  const why = k.ticket.comments.filter((body) => /^The proof tool “capture” fails on the base, so the pass cannot make the proof of this delivery: it exited with 1: Godot not found/.test(body));
  assert.equal(why.length, 1, k.ticket.comments.join("\n---\n"));
  assert.doesNotMatch(why[0] as string, /no display/i);
  assert.equal(designRequests(k.ticket).length, 2, k.ticket.comments.join("\n---\n"));
  const again = designRequests(k.ticket)[1] as string;
  assert.match(again, /The proof was not made, so no screenshot was taken; the chef checks it on screen: the proof tool “capture” fails on the base: its screens wait for #\d+: it exited with 1: Godot not found/);
  assert.doesNotMatch(again, /no display/i);
  assert.ok(waitsForChef(k.ticket), "the chef judges it, the proof being unseen");
  // The repair (#2) has a pass of its own, which runs the same tool: only the card's own going back is counted.
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 1, "tried once");
  assert.ok(!mergedAt(k));
  assert.equal(k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)), false);
});

test("a card whose tool really wrote no-display.txt is left as it is: its proof is not made again, the chef is not asked again (#6126)", async () => {
  const tool = switchedTool({ now: "no-display" });
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  const runs = tool.runs.length, review = reviewOf(k);
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.equal(tool.runs.length, runs);
  assert.deepEqual(reviewOf(k), review);
  assert.equal(designRequests(k.ticket).length, 1);
  assert.match(designRequests(k.ticket)[0] as string, /no display here could render: .*no GPU here/);
});

test("a card the chef got without screens because the box had no display is made again, with its screens, once the kitchen restarts on a box that draws, with no gesture (#6250)", async () => {
  const mode = { now: "no-display" as "no-display" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  for (let i = 0; i < 3; i++) await k.kitchen.turn();
  assert.equal(designRequests(k.ticket).length, 1);
  mode.now = "draws";
  const again = k.restart();
  await turnsUntil(() => designRequests(k.ticket).length === 2, again.turn);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
  assert.equal(reviewOf(k).screens.length, 1);
  for (let i = 0; i < 3; i++) await again.turn();
  assert.equal(designRequests(k.ticket).length, 2);
  assert.ok(waitsForChef(k.ticket) && !mergedAt(k));
});

test("a card without screens whose branch takes a commit that changes docs/captures/<n>/ is made again once, with no gesture; a box that still cannot draw does not loop (#6250)", async () => {
  const mode = { now: "no-display" as "no-display" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  const runs = tool.runs.length;
  moveBranch(k, { "docs/captures/1/review.json": "{}" });
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.ok(tool.runs.length > runs, k.lines.join("\n"));
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 1, "tried once for that head");
  mode.now = "draws";
  moveBranch(k, { "docs/captures/1/other.txt": "x" });
  await turnsUntil(() => designRequests(k.ticket).length === 2, k.kitchen.turn);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
});

test("a card that says images=none with no proof ref at all (the box never drew) goes back to the pass once when the kitchen restarts on a box that draws, with no gesture (#6254)", async () => {
  const mode = { now: "no-display" as "no-display" | "draws" }, tool = switchedTool(mode);
  const k = designKitchen({ design: "chef", proof: tool.proof });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  assert.match(designRequests(k.ticket)[0] as string, /no display here could render/, "the card says why it has no image");
  for (const repo of [join(k.root, "origin.git"), k.clone]) sh(repo, "update-ref", "-d", "refs/brigade/proof/1");
  mode.now = "draws";
  const again = k.restart();
  await turnsUntil(() => designRequests(k.ticket).length === 2, again.turn);
  assert.match(lastRequest(k.ticket).images, /^[0-9a-f]{64}$/, "the card shows images");
  for (let i = 0; i < 3; i++) await again.turn();
  assert.equal(designRequests(k.ticket).length, 2);
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 1, "once");
});

test("a risk-zone card that says images=none (proof: null) stays parked:chef when the kitchen restarts: only a review with a proof tool takes it back (#6254)", async () => {
  const k = designKitchen({ design: "auto", risk: ["protected/"], cook: PROTECTED });
  await turnsUntil(() => waitsForChef(k.ticket), k.kitchen.turn);
  assert.equal(lastRequest(k.ticket).images, "none", k.ticket.comments.join("\n---\n"));
  const again = k.restart();
  for (let i = 0; i < 4; i++) await again.turn();
  assert.equal(designRequests(k.ticket).length, 1);
  assert.ok(waitsForChef(k.ticket) && !k.ticket.labels.includes("in-pass"), k.lines.join("\n"));
  assert.equal(k.lines.filter((line) => /^#1 goes back to the pass/.test(line)).length, 0);
});
