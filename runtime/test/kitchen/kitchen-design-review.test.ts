// The design review of the kitchen (split from kitchen.test.ts, #5168; the no-CI and kept-delivery tests moved out, #6302).
import { reviewsOfOldKeys } from "../../src/shared/design/review-file.ts";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin, sh, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { answerBody, readRequest, type ReviewRequest } from "../../src/shared/design/review-file.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { epicKitchen, SOUND, designKitchen } from "../support/kitchen-scenes.ts";

const MINUTE = 60_000;

test("in `chef`, a lone ticket with a covered file gets a proof made by the pass with the review's tool: the pass is told, the kitchen merges it without the chef and leaves a `look:chef` mark, and the cook committed none (#4906, #4907, #5981, #6376)", async () => {
  const k = designKitchen({ design: "chef" });
  await turnsUntil(() => k.ticket.labels.includes("look:chef"), k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  assert.equal(k.ticket.labels.includes("parked:chef"), false);
  assert.equal(designRequests(k.ticket).length, 0, "the chef is asked nothing");
  const look = k.ticket.comments.find((body) => body.startsWith("To look at: PR #100 merged")) ?? "";
  assert.match(look, /\n\n<!-- brigade:look pr=100 images=[0-9a-f]{64} -->$/);
  assert.match(look, /!\[before\]\(https:\/\/github\.com\/o\/r\/blob\/[0-9a-f]{40}\/docs\/captures\/1\/feature-before\.png\?raw=true\)/);
  assert.match(look, /!\[after\]\(https:\/\/github\.com\/o\/r\/blob\/[0-9a-f]{40}\/docs\/captures\/1\/feature-after\.png\?raw=true\)/);
  const pass = k.inputs.find((one) => one.kind === "pass")?.input ?? "";
  assert.match(pass, /# Les captures de cette livraison[^\n]*\n\nLa cuisine a fait elle-même la preuve de docs\/captures\/1\/ avec l'outil de la review, sur la base et sur cette livraison \(1 écran/);
  assert.match(pass, /ouvre \*\*chaque\*\* image/);
  // The cook delivered no capture: the proof is a commit of the kitchen's own, `refs/brigade/proof/1`, made at the judged head.
  const origin = join(k.root, "origin.git"), judged = sh(origin, "rev-parse", "refs/heads/cook/1").trim();
  assert.equal(sh(origin, "ls-tree", "-r", "--name-only", "refs/heads/cook/1", "docs/captures").trim(), "");
  assert.deepEqual(sh(origin, "ls-tree", "-r", "--name-only", "refs/brigade/proof/1").trim().split("\n"), ["docs/captures/1/feature-after.png", "docs/captures/1/feature-before.png", "docs/captures/1/review.json"]);
  assert.equal(JSON.parse(sh(origin, "show", "refs/brigade/proof/1:docs/captures/1/review.json")).source, judged);
});

test("in `chef`, with no station that has the tool's capability, the pass says so on the ticket, naming it, once, and is launched without screens: the chef checks on screen, no cook gets it back (#5981, #6114)", async () => {
  const k = designKitchen({ design: "chef", capabilities: [] });
  await turnsUntil(() => k.ticket.comments.some((body) => /navigateur-headless/.test(body)), k.kitchen.turn);
  for (let i = 0; i < 4; i++) await k.kitchen.turn();
  assert.equal(k.ticket.comments.filter((body) => /^The pass cannot make the proof/.test(body)).length, 1, k.ticket.comments.join("\n---\n"));
  assert.match(k.ticket.comments.find((body) => /navigateur-headless/.test(body)) ?? "", /The pass cannot make the proof of this delivery with the tool “capture”: The tool “capture” needs the capability navigateur-headless, which station “station-1” does not provide\./);
  assert.equal(k.passes() > 0 || k.inputs.some((one) => one.kind === "pass"), true, k.lines.join("\n"));
  assert.equal(k.fake.prs[0]?.merged, false);
  const asked = designRequests(k.ticket)[0] as string | undefined;
  if (asked !== undefined) assert.doesNotMatch(asked, /no display here could render/);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), []);
  assert.equal(k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)), false);
});

test("in `chef`, a proof tool that fails on the base is repaired on the rail: the ticket says why once, names its repair, and is not held for it: the pass is launched through the whole kitchen turn and the chef sees an unseen proof, no cook gets it back (#6116, #6127, #6128, #6166)", async () => {
  const k = designKitchen({ design: "chef", failing: true });
  // The repair's labels as it is opened: later turns may cook, deliver and park it for the chef like any ticket (its own screens), which says nothing of how it was put on the rail.
  let opened: string[] | undefined;
  const watch = async () => { await k.kitchen.turn(); opened ??= [...k.fake.issues.values()].find((one) => one.labels.includes("proof-repair"))?.labels.slice(); };
  await turnsUntil(() => k.ticket.labels.includes("parked:chef"), watch);
  for (let i = 0; i < 3; i++) await watch();
  assert.ok(k.passes() >= 1, "a pass was launched for the green, conflict-free delivery");
  const repair = [...k.fake.issues.values()].find((one) => one.labels.includes("proof-repair"));
  assert.ok(repair !== undefined, k.lines.join("\n"));
  assert.deepEqual((opened ?? []).filter((label) => ["fire", "prio:0", "parked:chef"].includes(label)), ["fire", "prio:0"], "on the rail, never parked for the chef");
  assert.deepEqual(k.ticket.blockedBy ?? [], [], "nothing holds the delivery for its repair");
  assert.equal(k.ticket.comments.filter((body) => /^The proof tool “capture” fails on the base.*Godot not found/s.test(body)).length, 1, k.ticket.comments.join("\n---\n"));
  assert.match(k.ticket.comments.find((body) => /fails on the base/.test(body)) ?? "", new RegExp(`#${repair.number} repairs it, on the rail, and this delivery is not held for it`));
  assert.equal(k.ticket.labels.includes("parked:chef"), true, "the chef judges it, the proof being unseen");
  assert.equal(k.fake.prs[0]?.merged, false, "a delivery whose proof was not made is not merged as a look");
  assert.equal(k.ticket.labels.includes("look:chef"), false);
  assert.equal(k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)), false);
});

test("a proof that throws at every turn (the repair of the tool cannot be opened) holds no pass: the pass is launched within two turns, its proof unseen (#6173, regression of #6166)", async () => {
  const k = designKitchen({ design: "chef", failing: true });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (args[0] === "issue" && args[1] === "create") throw new Error("gh issue create: HTTP 422: Validation Failed"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 2; i++) await kitchen.turn();
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited past two turns with no pass\n${k.lines.join("\n")}`);
});

test("a proof that fails on a passing GitHub error at every retry holds no pass for ever: the pass is launched at the third try, its proof unseen (#6175, regression of #6173)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", failing: true, now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (args[0] === "issue" && args[1] === "create") throw new Error("gh issue create: HTTP 502: Bad Gateway"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 4; i++) { clock.t += 6 * 60_000; await kitchen.turn(); }
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited 24 minutes with no pass\n${k.lines.join("\n")}`);
});

test("a proof that cannot be read at every retry holds no pass for ever: the pass is launched at the first try, its proof unseen (#6179, regression of #6175)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", body: "Epic: #7", now: () => clock.t });
  const gh = k.fake.gh;
  let broken = false;
  k.fake.gh = async (args, input) => { if (broken && args[0] === "api" && args.at(-1)?.includes("/comments") && (broken = false, true)) throw new Error("gh api: HTTP 422: Validation Failed"); const done = await gh(args, input); if (args[0] === "issue" && args[1] === "edit" && args.includes("in-pass")) broken = true; return done; };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 4; i++) { clock.t += 6 * 60_000; broken = true; await kitchen.turn(); }
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited 24 minutes with no pass\n${k.lines.join("\n")}`);
});

test("a review that fails on an ordinary error at every retry holds no pass for ever: after three turns its ticket goes back to a cook with a try (#6180, regression of #6175)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (k.fake.prs.length > 0 && args[0] === "pr" && args[1] === "view") throw new Error("gh pr view: boom"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.fake.prs.length > 0, kitchen.turn);
  for (let i = 0; i < 6; i++) { clock.t += 6 * MINUTE; await kitchen.turn(); }
  assert.ok(k.passes() >= 1 || k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)) || !k.ticket.labels.includes("in-pass"), `the green delivery stayed in-pass with no pass after 24 minutes\n${k.lines.join("\n")}`);
});

test("a review that fails on a passing GitHub error at every retry holds no pass for ever: after six turns its green, conflict-free ticket goes back to a cook, with no try (#6183, regression of #6180)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { if (k.fake.prs.length > 0 && args[0] === "pr" && args[1] === "view") throw new Error("gh pr view: HTTP 502: Bad Gateway"); return gh(args, input); };
  const kitchen = k.restart();
  await turnsUntil(() => k.fake.prs.length > 0, kitchen.turn);
  for (let i = 0; i < 10; i++) { clock.t += 6 * MINUTE; await kitchen.turn(); }
  assert.ok(k.passes() >= 1 || k.ticket.comments.some((body) => /^Sent back to a cook/.test(body)) || !k.ticket.labels.includes("in-pass"), `the green delivery stayed in-pass with no pass after an hour\n${k.lines.join("\n")}`);
  assert.deepEqual(k.ticket.labels.filter((label) => /^try:/.test(label)), []);
});

test("an in-pass ticket that also carries parked:chef (the supervisor's blocked gesture) still gets its pass once its PR is green and conflict-free (#6185, regression of #6183)", async () => {
  const clock = { t: Date.parse("2026-12-21T20:00:00Z") };
  const k = designKitchen({ design: "chef", now: () => clock.t });
  const gh = k.fake.gh;
  k.fake.gh = async (args, input) => { const done = await gh(args, input); if (args[0] === "issue" && args[1] === "edit" && args.includes("in-pass") && !k.ticket.labels.includes("parked:chef")) k.ticket.labels.push("parked:chef"); return done; };
  const kitchen = k.restart();
  await turnsUntil(() => k.ticket.labels.includes("in-pass"), kitchen.turn);
  for (let i = 0; i < 4; i++) { clock.t += 6 * MINUTE; await kitchen.turn(); }
  assert.ok(k.ticket.labels.includes("parked:chef"));
  assert.ok(k.passes() >= 1, `the green, conflict-free delivery waited 24 minutes with no pass\n${k.lines.join("\n")}`);
});

test("what the pass judged is the pushed commit: a commit made in its own folder (not possible in the enclosure) moves nothing, the pushed head is the one merged (#4906, #5219, #6376)", async () => {
  const k = designKitchen({ design: "chef", pass: `echo sneaky >> feature.txt; git -c user.email=p@k -c user.name=pass commit -qam sneaky;` });
  await turnsUntil(() => k.fake.prs[0]?.merged === true, k.kitchen.turn);
  const pushed = sh(join(k.root, "origin.git"), "rev-parse", "refs/heads/cook/1").trim();
  assert.equal(k.fake.prs[0]?.mergedHead, pushed);
  assert.equal(existsSync(join(k.root, "wt", "review-1")), false, "the review folder is removed once the review ended");
});

test("an ordinary child of an epic is judged without captures, whatever its body says: no ticket takes an epic's captures any more (#4906, #5982)", async () => {
  const child = designKitchen({ design: "chef", body: "Epic: #7" });
  await turnsUntil(() => child.ticket.closed, child.kitchen.turn);
  assert.equal(child.fake.prs[0]?.merged, true, child.lines.join("\n"));
  assert.match(child.inputs.find((one) => one.kind === "pass")?.input ?? "", /# Les captures de cette livraison[^\n]*\n\nLa cuisine n'a fait aucune preuve[^\n]*ne refuse jamais[^\n]*parce que cette preuve manque/);
  const old = designKitchen({ design: "chef", body: "Epic: #7\n\nCaptures of epic #7" });
  await turnsUntil(() => old.ticket.closed, old.kitchen.turn);
  assert.equal(old.fake.prs[0]?.merged, true, old.lines.join("\n"));
  assert.equal(old.passes(), 1);
});

test("a delivery with a proof that touches a risk zone, whose pass does not say it reopens no leg of the lethal trifecta, still waits for the chef: no merge, no look mark (#6376, #6480)", async () => {
  const k = designKitchen({ design: "chef", risk: ["feature"] });
  await turnsUntil(() => k.ticket.labels.includes("parked:chef"), k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, false, k.lines.join("\n"));
  assert.equal(k.ticket.labels.includes("look:chef"), false);
  assert.equal(k.ticket.comments.some((body) => body.startsWith("To look at:")), false);
});

test("a delivery with a proof that touches a risk zone and reopens no leg of the lethal trifecta is merged, with one look mark for its screens and its risk zone (#6480)", async () => {
  const k = designKitchen({ design: "chef", risk: ["feature"], trifecta: "TRIFECTA: none" });
  await turnsUntil(() => k.ticket.labels.includes("look:chef"), k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  assert.deepEqual([k.ticket.labels.includes("parked:chef"), designRequests(k.ticket).length], [false, 0]);
  const look = k.ticket.comments.find((body) => body.startsWith("To look at: PR #100 merged")) ?? "";
  assert.match(look, /^To look at: PR #100 merged: it changes 1 screen, whose captures were made and which the pass judged right, and it touches a risk zone \(feature\.txt\), and the pass found it reopens no leg of the lethal trifecta/);
  assert.match(look, /!\[after\]\(https:\/\/github\.com\/o\/r\/blob\/[0-9a-f]{40}\/docs\/captures\/1\/feature-after\.png\?raw=true\)[^]*\n\n<!-- brigade:look pr=100 images=[0-9a-f]{64} -->$/);
});

test("an epic's release held by the chef still waits for the chef, its proof made: no merge, no look mark (#6376)", async () => {
  const { fake, ticket, restart } = epicKitchen("chef", [], SOUND, "chef");
  const kitchen = restart();
  await turnsUntil(() => waitsForChef(ticket), kitchen.turn);
  assert.equal(fake.prs[0]?.merged, false);
  assert.equal(ticket.labels.includes("look:chef"), false);
});

test("an epic's final PR gets the pass's proof too and merges with a look mark when its release is not the chef's: no captures ticket, no try (#4906, #5982, #5981, #6376)", async () => {
  const { fake, epic, ticket, restart, lines } = epicKitchen("auto", [], SOUND, "chef");
  let kitchen = restart();
  await kitchen.turn();
  await kitchen.turn();
  kitchen = restart();
  await turnsUntil(() => fake.prs[0]?.merged === true, kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  assert.deepEqual([...fake.issues.values()].filter((one) => one.number !== epic), [], "no child of any kind");
  assert.equal(designRequests(ticket).length, 0, ticket.comments.join("\n---\n"));
  assert.equal(ticket.comments.filter((body) => body.startsWith("To look at: PR #50 merged")).length, 1, lines.join("\n"));
  assert.ok(ticket.labels.includes("look:chef"));
  assert.deepEqual(ticket.labels.filter((label) => /^try:/.test(label)), []);
});

test("a cook's sketches wait while kitchen.json cannot be read: no delivery, no try, said once; once it is read, they go to the chef (#5107, 3)", async () => {
  const { root, clone } = origin();
  const fake = fakeGh();
  fake.options.origin = join(root, "origin.git");
  const issue = fake.add("Choose the layout", ["fire"]);
  writeFileSync(join(root, "sketches.json"), JSON.stringify({ question: "Which layout?", sketches: [{ letter: "A", name: "Rows", image: "a.png", reason: "Plain.", recommended: false }, { letter: "B", name: "Cards", image: "b.png", reason: "Roomy.", recommended: true }] }));
  writeFileSync(join(root, "sketch.png"), Buffer.from("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01image", "latin1"));
  const from = root.replaceAll("\\", "/"), folder = "docs/captures/1/sketches", cook = join(root, "sketching-cook.sh");
  writeFileSync(cook, `#!/bin/sh\ncat >/dev/null\nmkdir -p ${folder}\ncp "${from}/sketches.json" ${folder}/\nfor f in a b; do cp "${from}/sketch.png" ${folder}/$f.png; done\ngit add -A; git -c user.email=c@k -c user.name=cook commit -qm sketches\nprintf '%s\\n' '{"type":"result","result":"Two sketches are committed.\\nSKETCHES: Which layout?"}'\n`, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
  let readable = false;
  const kitchen = openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone), launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: cook, args: [], input, cwd, env, secrets: {} }), places: () => 2, settings: () => (readable ? { reviews: reviewsOfOldKeys({ design: "chef" }) } : null), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  await turnsUntil(() => lines.some((line) => line.includes("sketches wait")), kitchen.turn);
  for (let i = 0; i < 3; i++) await kitchen.turn();
  const ticket = fake.issues.get(issue) as FakeIssue;
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 sketches wait: kitchen.json cannot be read"]);
  assert.equal(fake.prs.length, 0);
  assert.deepEqual(ticket.labels.filter((label) => /^try:|^parked/.test(label)), []);
  assert.ok(ticket.labels.includes("taken"), ticket.labels.join(","));
  readable = true;
  await turnsUntil(() => ticket.labels.includes("parked:chef"), kitchen.turn);
  assert.equal(fake.prs.length, 0, lines.join("\n"));
  assert.ok(ticket.comments.some((body) => body.startsWith("Parked for the chef: choose a direction. Which layout?")), ticket.comments.join("\n"));
  assert.deepEqual(ticket.labels.filter((label) => /^try:/.test(label)), []);
});

test("in `auto`, the same deliveries are judged as before: no captures asked, no design text in a prompt (#4906)", async () => {
  const k = designKitchen({ design: "auto" });
  await turnsUntil(() => k.ticket.closed, k.kitchen.turn);
  assert.equal(k.fake.prs[0]?.merged, true, k.lines.join("\n"));
  for (const one of k.inputs) assert.ok(!/captures/i.test(one.input), `${one.kind} prompt`);
  const epic = epicKitchen("auto", [], SOUND);
  await turnsUntil(() => epic.ticket.closed, epic.kitchen.turn);
  assert.equal(epic.fake.prs[0]?.merged, true, epic.lines.join("\n"));
});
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

