// The pass makes a review's proof itself (#5981): the review's tool, run on the base and on the head, on a station that has its capability.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { coveredTool, NO_DISPLAY, proofMaker, proofRef, PROOF_DIR, type ProofRun } from "../../src/design/proof.ts";
import { coveringReview, decided, parseReview, reviewsOfOldKeys, type KitchenSettings } from "../../src/shared/design/review-file.ts";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import type { Tool } from "../../src/shared/tools-declaration.ts";
import { dependsOn } from "../../src/shared/dependencies.ts";
import { requestBody } from "../../src/shared/design/decisions.ts";
import { checkCaptures } from "../../src/design/captures.ts";
import { proofRun } from "../../src/bac-a-sable/proof-run.ts";
import { PNG_HEADER } from "../support/kitchen-scenes.ts";
import { station } from "../../src/station-pause.ts";
import { brigadeRailGh } from "../support/brigade-rail.ts";
import { brigadeRail } from "../../src/ticket-store/github/kitchen-defect.ts";

const settings = { reviews: reviewsOfOldKeys({ design: "chef", screens: ["app/vue/"] }) };
const TOOL: Tool = { name: "capture", command: "scripts/capture.sh", hosts: [], capability: "navigateur-headless", display: true as const };
const git: Git = (cwd, args, input, bytes) => gitCli(process.env, cwd)(cwd, args, input, bytes);

// The tickets the kitchen opens and links to repair a tool (#6127): opened from #100 on; `refuse` makes the next opening fail as GitHub would.
type Repairs = ReturnType<typeof repairs>;
function repairs() {
  const opened: Array<{ number: number; title: string; body: string; labels: string[] }> = [], blocks: Array<[number, number]> = [];
  let refusals = 0;
  const tickets = {
    labelled: async (label: string) => opened.filter((one) => one.labels.includes(label)).map((one) => ({ number: one.number, title: one.title, open: true })),
    ensureLabels: async () => {},
    open: async (title: string, body: string, labels: string[] = []) => {
      if (refusals > 0) throw new Error(`gh: HTTP 502 (refusal ${refusals--})`);
      opened.push({ number: 100 + opened.length, title, body, labels });
      return 99 + opened.length;
    },
    blockers: async (ticket: number) => blocks.filter(([one]) => one === ticket).map(([, by]) => by),
    block: async (ticket: number, by: number) => void blocks.push([ticket, by]),
  };
  return { opened, blocks, tickets, refuse: () => void refusals++ };
}

// A clone with a remote: `main` with a screen and a code file, `feature` that changes `changed`, and the folders the pass runs the tool in.
function scene(changed: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "proof-"));
  const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-c", "commit.gpgsign=false", ...args], { cwd, stdio: "pipe" }).toString().trim();
  const clone = join(root, "clone"), remote = join(root, "remote.git");
  mkdirSync(clone);
  sh(root, "init", "-q", "--bare", "-b", "main", remote);
  sh(clone, "init", "-q", "-b", "main");
  sh(clone, "remote", "add", "origin", remote);
  mkdirSync(join(clone, "app/vue"), { recursive: true });
  writeFileSync(join(clone, "app/vue/card.txt"), "one\n");
  writeFileSync(join(clone, "code.txt"), "x\n");
  sh(clone, "add", "-A");
  sh(clone, "commit", "-qm", "seed");
  sh(clone, "push", "-q", "origin", "main");
  sh(clone, "fetch", "-q", "origin");
  sh(clone, "checkout", "-q", "-b", "feature");
  for (const [path, text] of Object.entries(changed)) { mkdirSync(dirname(join(clone, path)), { recursive: true }); writeFileSync(join(clone, path), text); }
  sh(clone, "add", "-A");
  sh(clone, "commit", "-qm", "work");
  const head = sh(clone, "rev-parse", "HEAD");
  const folders = { base: join(root, "base"), head: join(root, "head") };
  for (const folder of Object.values(folders)) mkdirSync(folder);
  const comments: string[] = [], sentBack: string[] = [], runs: string[] = [];
  // Draws the screens named in `screens`, each the folder's own bytes unless the folder is the base's.
  const run = (screens: Record<string, { base: string; head: string }>): ProofRun => async (folder) => {
    runs.push(folder === folders.base ? "base" : "head");
    mkdirSync(join(folder, PROOF_DIR), { recursive: true });
    for (const [name, text] of Object.entries(screens)) writeFileSync(join(folder, PROOF_DIR, `${name}.png`), Buffer.concat([PNG_HEADER, Buffer.from(folder === folders.base ? text.base : text.head)]));
    return null;
  };
  const station = (capabilities: string[]) => ({ station: () => ({ name: "station-1", capabilities: new Set(capabilities), secrets: new Set<string>() }), declared: async () => [TOOL] });
  const maker = (options: { capabilities?: string[]; run?: ProofRun; settings?: KitchenSettings; tickets?: Repairs["tickets"]; brigade?: ReturnType<typeof brigadeRail>; deadlineMs?: number }) => proofMaker({
    ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }),
    git, clone, base: () => "main", settings: () => options.settings ?? settings, tools: station(options.capabilities ?? ["navigateur-headless"]), ...(options.run === undefined ? {} : { run: options.run }), ...(options.tickets === undefined ? {} : { tickets: options.tickets }), ...(options.brigade === undefined ? {} : { brigade: options.brigade }),
    baseFolder: async () => folders.base, sendBack: async (_issue, reason) => { sentBack.push(reason); }, comments: async () => comments, comment: async (_n, body, marker) => { comments.push(`${body}${marker}`); },
  });
  const issue = { number: 7, title: "t", labels: [], trusted: true, dependsOn: [] };
  return { sh, clone, remote, head, folders, comments, sentBack, runs, run, maker, issue };
}

test("a delivery that changes a covered file gets a proof made by the pass with the review's tool: the screens that differ, as a commit of their own on the remote too", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const made = await s.maker({ run: s.run({ card: { base: "same", head: "other" }, list: { base: "same", head: "same" }, fresh: { base: "", head: "new" } }) })(s.issue, s.head, s.folders.head);
  assert.equal(made, true);
  assert.deepEqual(s.runs, ["base", "head"], "the tool ran on the base and on the head");
  const files = s.sh(s.clone, "ls-tree", "-r", "--name-only", proofRef(7)).split("\n");
  assert.deepEqual(files, ["docs/captures/7/card-after.png", "docs/captures/7/card-before.png", "docs/captures/7/fresh-after.png", "docs/captures/7/fresh-before.png", "docs/captures/7/review.json"], "list.png, the same on both sides, is no screen");
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.equal(review.source, s.head);
  assert.deepEqual(review.screens.map((one: { name: string; note: string }) => [one.name, one.note]), [["card", "Changed on screen."], ["fresh", "Changed on screen."]]);
  assert.equal(s.sh(s.remote, "rev-parse", proofRef(7)), s.sh(s.clone, "rev-parse", proofRef(7)), "pushed to the remote, where the app reads it");
  assert.ok(existsSync(join(s.folders.head, "docs/captures/7/review.json")), "and in the pass's folder, for it to open");
});

test("a new screen has no before, a removed one has no after, and a tool that shows no difference gives a proof that says so", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const only = (name: string, side: "base" | "head") => async (folder: string) => {
    mkdirSync(join(folder, PROOF_DIR), { recursive: true });
    if ((folder === s.folders.base) === (side === "base")) writeFileSync(join(folder, PROOF_DIR, `${name}.png`), PNG_HEADER);
    return null;
  };
  await s.maker({ run: async (folder, tool) => { await only("fresh", "head")(folder); return only("gone", "base")(folder).then(() => null); } })(s.issue, s.head, s.folders.head);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual(review.screens.map((one: { name: string; before: string | null; after: string | null }) => [one.name, one.before, one.after]), [["fresh", null, "fresh-after.png"], ["gone", "gone-before.png", null]]);
  await s.maker({ run: s.run({ card: { base: "same", head: "same" } }) })(s.issue, s.head, s.folders.head);
  const same = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual([same.screens, same.reason], [[], "the tool “capture” shows the same on the base and on this delivery"]);
});

test("a delivery that changes no covered file has no proof: the tool is not run, nothing is made, nothing is said", async () => {
  const s = scene({ "code.txt": "y\n" });
  assert.equal(coveredTool(settings, ["code.txt"]), null);
  assert.equal(await s.maker({ run: s.run({ card: { base: "a", head: "b" } }) })(s.issue, s.head, s.folders.head), true);
  assert.deepEqual(s.runs, []);
  assert.throws(() => s.sh(s.clone, "rev-parse", "--verify", proofRef(7)));
  assert.deepEqual(s.comments, []);
  // The proof's own folder is no covered file either, and a review that names the tool itself covers its files.
  assert.equal(coveredTool({ reviews: reviewsOfOldKeys({ design: "chef", screens: [] }) }, ["docs/captures/7/review.json"]), null);
  assert.equal(coveredTool({ reviews: [{ paths: ["app/"], proof: "render", judge: "chef" }] }, ["app/x.ts"]), "render");
});

test("with no station that has the capability, the pass says so on the ticket, naming it, once; the tool is not run and the pass is launched with an unseen proof (#6114)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const make = s.maker({ capabilities: ["gpu"], run: s.run({ card: { base: "a", head: "b" } }) });
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  assert.equal(await make(s.issue, s.head, s.folders.head), true, "asked again at the next turn");
  assert.deepEqual(s.runs, []);
  assert.equal(s.comments.length, 1, s.comments.join("\n"));
  assert.match(s.comments[0] as string, /^The pass cannot make the proof of this delivery with the tool “capture”: The tool “capture” needs the capability navigateur-headless, which station “station-1” does not provide\./);
  assert.match(JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`)).reason, /^The proof was not made.*cannot run here/);
});

test("a tool that fails on the base is never shown as «no display»: with no rail to put its repair on, it is reported on the ticket once, and the pass is launched all the same with an unseen proof that names the failure (#6116, #6128)", async () => {
  const failing = scene({ "app/vue/card.txt": "two\n" });
  const make = failing.maker({ run: async () => "it exited with 1: Godot not found" });
  assert.equal(await make(failing.issue, failing.head, failing.folders.head), true, "the pass is not held");
  assert.equal(await make(failing.issue, failing.head, failing.folders.head), true, "asked again at the next turn");
  assert.equal(failing.comments.length, 1, failing.comments.join("\n"));
  assert.match(failing.comments[0] as string, /^The proof tool “capture” fails on the base.*Godot not found.*needs repair/s);
  const review = JSON.parse(failing.sh(failing.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual(review.screens, []);
  assert.match(review.reason, /^The proof was not made.*fails on the base.*Godot not found/s);
  assert.doesNotMatch(review.reason, /No display/);
  const text = scene({ "app/vue/card.txt": "two\n" });
  const notPng: ProofRun = async (folder) => (mkdirSync(join(folder, PROOF_DIR), { recursive: true }), writeFileSync(join(folder, PROOF_DIR, "card.png"), "just text"), null);
  assert.equal(await text.maker({ run: notPng })(text.issue, text.head, text.folders.head), true);
  assert.match(text.comments[0] as string, /card\.png is not a PNG image/);
});

test("a tool that fails on the base puts one repair ticket on the rail per reason, with the reason, never for the chef: each delivery says which ticket repairs it and is held for none (#6127, #6166)", async () => {
  const fix = repairs(), one = scene({ "app/vue/card.txt": "two\n" }), two = scene({ "app/vue/card.txt": "three\n" }), other = scene({ "app/vue/card.txt": "four\n" });
  const stopped = (tail: string) => async () => `preparing the folder failed: the project's worktree setup was stopped after 600 s: npm warn ${tail}`;
  assert.equal(await one.maker({ run: stopped("41% fetched"), tickets: fix.tickets })(one.issue, one.head, one.folders.head), true);
  assert.equal(await two.maker({ run: stopped("97% fetched"), tickets: fix.tickets })({ ...two.issue, number: 8 }, two.head, two.folders.head), true);
  assert.deepEqual(fix.opened.map((ticket) => [ticket.number, ticket.title, ticket.labels]), [[100, "Repair the proof tool “capture”: on the base, preparing the folder failed: the project's worktree setup was stopped after 600 s", ["fire", "prio:0", "proof-repair"]]], "one ticket for one reason, whatever the tail of what the tool said; on the rail, never parked for the chef");
  assert.match(fix.opened[0]?.body as string, /worktree setup was stopped after 600 s: npm warn 41% fetched/, "with the reason it got");
  assert.deepEqual(dependsOn(fix.opened[0]?.body as string), [], "the repair waits for no delivery");
  assert.deepEqual(fix.blocks, [], "no delivery is blocked by it: a hold on a repair deadlocked the repair of main (#6166)");
  for (const comments of [one.comments, two.comments]) {
    assert.equal(comments.length, 1);
    assert.match(comments[0] as string, /^The proof tool “capture” fails on the base.*#100 repairs it, on the rail, and this delivery is not held for it/s);
    assert.doesNotMatch(comments[0] as string, /chef (to|must) repair/, "nothing asks the chef to repair the tool");
  }
  assert.equal(await other.maker({ run: async () => "it exited with 1: Godot not found", tickets: fix.tickets })({ ...other.issue, number: 9 }, other.head, other.folders.head), true);
  assert.deepEqual(fix.opened.map((ticket) => ticket.title), ["Repair the proof tool “capture”: on the base, preparing the folder failed: the project's worktree setup was stopped after 600 s", "Repair the proof tool “capture”: on the base, it exited with 1"], "another reason, another ticket");
  assert.deepEqual(fix.blocks, []);
});

test("a failure on the base that only the kitchen's folder makes is filed on Brigade's repository with the project and the failure; the card names it, never asks the chef; the project's own failure stays on its rail (#6247)", async () => {
  const rail = repairs(), brigade = brigadeRailGh(), s = scene({ "app/vue/card.txt": "two\n" }), own = scene({ "app/vue/card.txt": "three\n" }), hidden = scene({ "app/vue/card.txt": "four\n" });
  const missing = "it exited with 1: Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'playwright' imported from scripts/capture.ts";
  const on = (project: string | null) => ({ ...brigadeRail(brigade.gh, "benomite/espace"), project: async () => project });
  assert.equal(await s.maker({ run: async () => missing, tickets: rail.tickets, brigade: on("benomite/espace") })(s.issue, s.head, s.folders.head), true, "the pass is launched, held for nothing");
  assert.equal(rail.opened.length, 0, "nothing on the project's rail: no cook of the project can repair the kitchen");
  assert.deepEqual(brigade.tickets.map((one) => [one.title, one.labels]), [["Repair the kitchen's proof folder: the tool “capture” of benomite/espace fails on the base with ERR_MODULE_NOT_FOUND", ["fire", "prio:0", "kitchen-defect"]]]);
  assert.match(brigade.tickets[0]?.body as string, /The pass cannot make the proofs of benomite\/espace.*failure of the kitchen's environment.*benomite\/espace#7.*Cannot find package 'playwright'/s, "the project and the failure in its body");
  assert.match(brigade.tickets[0]?.body as string, /On the station, `commands\/proof-replay\.ts <project> 7` replays this proof as the pass makes it and says what the base and the delivery each produced/, "and how its cook gets what each side produced (#6274)");
  assert.equal(s.comments.length, 1);
  assert.match(s.comments[0] as string, /kitchen's own environment, not this project's code: Brigade's ticket benomite\/brigade#100 repairs it, and this delivery is not held for it/);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.match(review.reason, /^The proof was not made.*its screens wait for benomite\/brigade#100: /, "the card says which Brigade ticket it waits for");
  for (const text of [s.comments[0] as string, review.reason as string]) assert.doesNotMatch(text, /chef (to|must|should) repair|needs repair/, "the chef is never asked to repair the kitchen");
  assert.equal(await own.maker({ run: async () => "it exited with 1: Godot not found", tickets: rail.tickets, brigade: on("benomite/espace") })({ ...own.issue, number: 8 }, own.head, own.folders.head), true);
  assert.deepEqual([rail.opened.map((one) => one.labels.at(-1)), brigade.tickets.length], [["proof-repair"], 1], "the project's own tool failing goes on its rail, as before");
  assert.match(own.comments[0] as string, /#100 repairs it, on the rail/);
  await hidden.maker({ run: async () => missing, tickets: rail.tickets, brigade: on(null) })({ ...hidden.issue, number: 9 }, hidden.head, hidden.folders.head);
  assert.equal(brigade.tickets[1]?.title, "Repair the kitchen's proof folder: the tool “capture” of a private project fails on the base with ERR_MODULE_NOT_FOUND");
  assert.doesNotMatch(brigade.tickets[1]?.body as string, /espace|playwright|capture\.ts/, "nothing of a private project goes on Brigade's rail");
});

test("the supervisor files a proof repair that the kitchen's environment caused on Brigade, never on the project's rail nor for the chef (#6247)", () => {
  const supervisor = readFileSync(new URL("../../../agents/kitchen/supervisor.md", import.meta.url), "utf8");
  assert.match(supervisor, /ticket `proof-repair` du projet dont l'échec vient de l'environnement de la cuisine[^\n]*geste `kitchen`[^\n]*fermes \(`close`\)[^\n]*jamais `chef` ni `blocked`/);
});

test("a repair ticket GitHub refuses to open is opened at the next turn, without running the tool again; then the delivery is told once (#6127)", async () => {
  const fix = repairs(), s = scene({ "app/vue/card.txt": "two\n" });
  let calls = 0;
  const make = s.maker({ run: async () => (calls++, "it exited with 1: Godot not found"), tickets: fix.tickets });
  fix.refuse();
  await assert.rejects(make(s.issue, s.head, s.folders.head), /HTTP 502/);
  assert.deepEqual([fix.opened.length, s.comments.length], [0, 0]);
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  assert.equal(await make(s.issue, s.head, s.folders.head), true, "told once, judged both times (#6156)");
  assert.equal(calls, 1, "the tool ran once");
  assert.deepEqual([fix.opened.length, fix.blocks.length, s.comments.length], [1, 0, 1]);
});

test("once the repair is merged, the held delivery gets its proof with its screens, with no gesture from the chef (#6127)", async () => {
  const fix = repairs(), s = scene({ "app/vue/card.txt": "two\n" });
  let repaired = false;
  const draw = s.run({ card: { base: "same", head: "other" } });
  const make = s.maker({ run: async (folder, tool, npm, setup) => (folder === s.folders.base && !repaired ? "it exited with 1: Godot not found" : draw(folder, tool, npm, setup)), tickets: fix.tickets });
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  // The repair is merged: the base moves, and the delivery is asked again by the next pass the kitchen launches.
  repaired = true;
  s.sh(s.clone, "checkout", "-q", "main");
  writeFileSync(join(s.clone, "setup.sh"), "repaired\n");
  s.sh(s.clone, "add", "-A");
  s.sh(s.clone, "commit", "-qm", "the repair");
  s.sh(s.clone, "push", "-q", "origin", "main");
  s.sh(s.clone, "fetch", "-q", "origin");
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual(review.screens.map((one: { name: string; before: string; after: string }) => [one.name, one.before, one.after]), [["card", "card-before.png", "card-after.png"]]);
  assert.equal(fix.opened.length, 1);
});

test("the repair's own delivery is proved by its head alone: the failure on its base is the one it repairs, and no other repair is opened (#6127)", async () => {
  const fix = repairs(), s = scene({ "app/vue/card.txt": "two\n" });
  const draw = s.run({ card: { base: "same", head: "fixed" } });
  const run: ProofRun = async (folder, tool, npm, setup) => (folder === s.folders.base ? "it exited with 1: Godot not found" : draw(folder, tool, npm, setup));
  assert.equal(await s.maker({ run, tickets: fix.tickets })({ ...s.issue, labels: ["in-pass", "proof-repair"] }, s.head, s.folders.head), true);
  assert.equal(fix.opened.length, 0);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual(review.screens.map((one: { name: string; before: string | null; after: string }) => [one.name, one.before, one.after]), [["card", null, "card-after.png"]]);
});

test("a screen whose only change is a sample that is gone holds nothing: the ticket says so and the pass is launched with an unseen proof (#6128)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const sample: ProofRun = async (folder) => (mkdirSync(join(folder, PROOF_DIR), { recursive: true }), folder === s.folders.base && writeFileSync(join(folder, PROOF_DIR, "voice.mp3"), "sound"), null);
  assert.equal(await s.maker({ run: sample })(s.issue, s.head, s.folders.head), true);
  assert.match(s.comments[0] as string, /voice lost a sample or a build/);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual(review.screens, []);
  assert.match(review.reason, /^The proof was not made.*voice lost a sample/s);
});

test("no agent instruction still asks a cook to commit captures or a review.json: the cook's design rules forbid it, and none gives the file's format", () => {
  const dir = join(import.meta.dirname, "../../../agents/kitchen");
  const text = (name: string) => readFileSync(join(dir, name), "utf8");
  assert.match(text("design-cook.md"), /Tu ne prends ni ne commites aucune capture, et tu n'écris aucun `review\.json`/);
  for (const name of ["cook.md", "cook-again.md", "design-cook.md", "design-manager.md", "design-pass.md"]) {
    assert.doesNotMatch(text(name), /"source"|"screens"|commite (?:d'abord )?(?:le code, puis |tes )?captures|prends les captures/i, name);
  }
  // The pass is told the kitchen makes the proof, and that a cook's own are not read.
  assert.match(text("design-pass.md"), /Le cook ne fait aucune preuve : la cuisine la fait elle-même/);
});

test("a proof that failed is not made again on the same head: two rounds launch the tool once, a new commit launches it again", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  let launched = 0;
  const make = s.maker({ run: async (folder) => (launched += 1, folder === s.folders.head ? "it exited with 1: no browser" : (mkdirSync(join(folder, PROOF_DIR), { recursive: true }), null)) });
  assert.equal(await make(s.issue, s.head, s.folders.head), false);
  // Back in the pass on the same head, nothing is held for it (#6156): the pass is launched with an unseen proof that says why, the tool is not run again.
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  assert.equal(launched, 2);
  assert.match(JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`)).reason, /^The proof was not made.*no browser/s);
  assert.equal(await make(s.issue, `${s.head}^{commit}`, s.folders.head), false);
  assert.equal(launched, 4);
});

test("a delivery whose repair ticket no longer blocks it is not held for the tool's failure on the base: the pass is launched with an unseen proof (#6156)", async () => {
  const fix = repairs(), s = scene({ "app/vue/card.txt": "two\n" });
  let calls = 0;
  const make = s.maker({ run: async () => (calls++, "it exited with 1: Godot not found"), tickets: fix.tickets });
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  assert.equal(await make(s.issue, s.head, s.folders.head), true, "judged each time it comes back");
  assert.equal(calls, 1);
  assert.match(JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`)).reason, /^The proof was not made.*Godot not found/s);
});

test("more screens than a review holds still go to the judge: the first 12, each saying how many differ", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const screens = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`screen-${String(i).padStart(2, "0")}`, { base: "a", head: "b" }]));
  assert.equal(await s.maker({ run: s.run(screens) })(s.issue, s.head, s.folders.head), true);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.equal(review.screens.length, 12);
  assert.match(review.screens[0].note, /13 screens differ, the first 12 are shown/);
  assert.match(review.screens[0].note, /Not shown: screen-12\./);
  assert.match(readFileSync(join(import.meta.dirname, "../../../agents/kitchen/design-pass.md"), "utf8"), /the first 12 are shown/);
  assert.deepEqual(s.comments, []);
});

test("about 200 differing screens with long names: the note stays under the text limit and the review.json parses", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const screens = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`${"very-long-screen-name-".repeat(3)}${String(i).padStart(3, "0")}`, { base: "a", head: "b" }]));
  assert.equal(await s.maker({ run: s.run(screens) })(s.issue, s.head, s.folders.head), true);
  const text = s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`);
  const review = parseReview(text);
  assert.ok(!("invalid" in review), JSON.stringify(review));
  assert.equal(review.screens.length, 12);
  assert.ok(review.screens[0]!.note.length < 2000);
  assert.match(review.screens[0]!.note, /200 screens differ.* and \d+ more/);
  assert.deepEqual(s.comments, []);
});

test("a tool that works on the base and fails on the delivery sends the ticket back to a cook with the reason, once per head", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  let launched = 0;
  const make = s.maker({ run: async (folder) => (launched += 1, mkdirSync(join(folder, PROOF_DIR), { recursive: true }), folder === s.folders.base ? null : "it exited with 1: syntax error") });
  assert.equal(await make(s.issue, s.head, s.folders.head), false);
  assert.equal(await make(s.issue, s.head, s.folders.head), true, "sent back once; back in the pass on the same head, it is judged with an unseen proof (#6156)");
  assert.equal(s.sentBack.length, 1);
  assert.match(s.sentBack[0] as string, /works on the base and fails on this delivery: it exited with 1: syntax error/);
  assert.equal(launched, 2, "launched on the base and the head, not again on the same head");
  assert.deepEqual(s.comments, []);
});

test("a module missing only in the delivery's folder is the pass's environment failing: said once, nothing sent back, no refusal (#6238)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const missing = "it exited with 1: Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'playwright'";
  const run: ProofRun = async (folder) => (mkdirSync(join(folder, PROOF_DIR), { recursive: true }), folder === s.folders.base ? null : missing);
  assert.equal(await s.maker({ run })(s.issue, s.head, s.folders.head), true, "the pass is launched, with an unseen proof");
  assert.deepEqual(s.sentBack, []);
  assert.equal(s.comments.length, 1);
  assert.match(s.comments[0] as string, /failure of the pass's environment, not of the delivery/);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual(review.screens, []);
  assert.match(review.reason, /could not run in the pass's folder/);
});

test("a sample review judged by alice: its proof is the audio the tool wrote, and its judge is alice, never the chef nor a no-change proof (#6074)", async () => {
  const voice: KitchenSettings = { reviews: [{ paths: ["app/vue/"], proof: "capture", judge: "alice" }] };
  const s = scene({ "app/vue/card.txt": "two\n" });
  const run: ProofRun = async (folder) => {
    mkdirSync(join(folder, PROOF_DIR), { recursive: true });
    writeFileSync(join(folder, PROOF_DIR, "voice.ogg"), folder === s.folders.base ? "old clip" : "new clip");
    writeFileSync(join(folder, PROOF_DIR, "app.build"), `https://builds.example/app/${folder === s.folders.base ? 41 : 42}\n`);
    return null;
  };
  assert.equal(await s.maker({ run, settings: voice })(s.issue, s.head, s.folders.head), true);
  const review = parseReview(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.ok(!("invalid" in review), JSON.stringify(review));
  if ("invalid" in review) return;
  assert.deepEqual(review.screens.map((one) => [one.name, one.before, one.after, one.sample, one.build]), [["app", null, null, undefined, "https://builds.example/app/42"], ["voice", null, null, "voice-sample.ogg", undefined]]);
  assert.equal(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/voice-sample.ogg`), "new clip");
  assert.equal(decided(voice).judges.design(["app/vue/card.txt"]), "alice");
  // The same clip on both sides is no change, and says so; the proof is never silently empty because the tool writes no PNG.
  const quiet = scene({ "app/vue/card.txt": "two\n" });
  await quiet.maker({ run: async (folder) => { mkdirSync(join(folder, PROOF_DIR), { recursive: true }); writeFileSync(join(folder, PROOF_DIR, "voice.ogg"), "clip"); return null; }, settings: voice })(quiet.issue, quiet.head, quiet.folders.head);
  assert.deepEqual(JSON.parse(quiet.sh(quiet.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`)).screens, []);
});

test("a delivery that changes only the second review's files gets that review's tool, judge and reference (#6074)", () => {
  const two: KitchenSettings = { reviews: [{ paths: ["app/"], proof: "capture", judge: "chef", reference: "ref/a.png" }, { paths: ["audio/"], proof: "render", judge: "alice", reference: "ref/b.png" }] };
  assert.equal(coveredTool(two, ["audio/x.ogg"]), "render");
  assert.equal(coveredTool(two, ["app/x.ts"]), "capture");
  assert.equal(decided(two).judges.design(["audio/x.ogg"]), "alice");
  assert.equal(decided(two).judges.design(["app/x.ts"]), "chef");
  assert.equal(coveringReview(two.reviews, ["audio/x.ogg"])?.reference, "ref/b.png");
});

test("a tool that cannot render here says why in no-display.txt: the proof has no screens and a reason for the chef, the ticket is neither held nor sent back", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const noDisplay = (text: string): ProofRun => async (folder) => { mkdirSync(join(folder, PROOF_DIR), { recursive: true }); writeFileSync(join(folder, PROOF_DIR, NO_DISPLAY), text); return null; };
  assert.equal(await s.maker({ run: noDisplay("Godot has no display or GPU here\n") })(s.issue, s.head, s.folders.head), true);
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.equal(review.source, s.head);
  assert.deepEqual(review.screens, []);
  assert.match(review.reason, /^No display to render this delivery.*Godot has no display or GPU here$/);
  assert.ok(!("invalid" in (parseReview(JSON.stringify(review)) as object)), "the app reads it");
  assert.deepEqual([s.comments, s.sentBack], [[], []]);
});

test("a tool with no display gets its reason to the chef's card in one line, never a silent `images=none`; an empty no-display.txt is never read as «no change» (#6240)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const noDisplay = (text: string): ProofRun => async (folder) => { mkdirSync(join(folder, PROOF_DIR), { recursive: true }); writeFileSync(join(folder, PROOF_DIR, NO_DISPLAY), text); return null; };
  const request = { kind: "review", pr: 75, head: s.head, images: "none", change: "c0ffee" } as const;
  const asked = async () => {
    const seen = await checkCaptures({ git, cwd: s.clone, head: s.head, base: "origin/main", folder: "docs/captures/7", proof: proofRef(7), settings });
    assert.equal(seen.kind, "unseen", "the judge is asked, with no screen, and the delivery is not merged as a «no change»");
    return requestBody(request, { screens: seen.kind === "unseen" ? seen.reason : 0, risky: [], release: false });
  };
  assert.equal(await s.maker({ run: noDisplay("Godot needs a window:\n  no DISPLAY, no GPU here\n") })(s.issue, s.head, s.folders.head), true);
  const text = await asked();
  assert.equal(text, "The pass approves PR #75, but it changes screens no display here could render: No display to render this delivery, so no screenshot was taken; the chef checks it on screen: Godot needs a window: no DISPLAY, no GPU here: it waits for the chef.");
  rmSync(join(s.folders.head, PROOF_DIR), { recursive: true, force: true });
  assert.equal(await s.maker({ run: noDisplay("") })(s.issue, s.head, s.folders.head), true);
  assert.match(await asked(), /no display here could render: .*the tool wrote no-display\.txt with no reason: it waits for the chef\.$/);
});

test("a Godot project's tool, which needs a window, draws the before and after of a changed scene on a Linux station through its virtual display: the chef gets the screens, not «no display» (#6240)", { skip: process.platform === "win32" && "skipped on win32: the stand-in enclosure, xvfb-run and tool are #!/bin/sh scripts" }, async () => {
  const s = scene({ "app/vue/main.tscn": "[node name=\"Title\" type=\"Label\"]\ntext = \"Lectore\"\n" }), bin = join(s.clone, "..", "bin");
  const script = (path: string, body: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `#!/bin/sh\n${body}\n`); chmodSync(path, 0o755); };
  // The enclosure runs what follows `--`; `xvfb-run` gives the display, as the station's package installs it.
  script(join(bin, "bwrap"), `while [ "$1" != "--" ]; do shift; done; shift; exec "$@"`);
  script(join(bin, "xvfb-run"), `while [ "$1" != "-s" ]; do shift; done; shift 2; DISPLAY=:99 exec "$@"`);
  // The project's tool, as Godot's: no window, no image (it says so and exits 0); with one, the scene as it is in the folder.
  for (const [folder, scene] of [[s.folders.base, "[node name=\"Title\" type=\"Label\"]\n"], [s.folders.head, "[node name=\"Title\" type=\"Label\"]\ntext = \"Lectore\"\n"]] as const) {
    script(join(folder, TOOL.command), `cd "$BRIGADE_WORKTREE"; mkdir -p "$2"; [ -n "$DISPLAY" ] || { echo "Godot needs a window" > "$2/no-display.txt"; exit 0; }; cat scripts/header.png app/vue/main.tscn > "$2/main.png"`);
    writeFileSync(join(folder, "scripts", "header.png"), PNG_HEADER);
    mkdirSync(join(folder, "app", "vue"), { recursive: true });
    writeFileSync(join(folder, "app", "vue", "main.tscn"), scene);
  }
  const make = s.maker({ run: proofRun(s.clone, { PATH: `${bin}:${process.env.PATH}`, BRIGADE_SANDBOX_BIN: join(bin, "bwrap") }, "linux") });
  while ((await make(s.issue, s.head, s.folders.head)) === "making") while (make.making().length > 0) await new Promise((resolve) => setTimeout(resolve, 10)); // the tool runs in the background: until it ends
  assert.ok(existsSync(join(s.folders.head, "docs/captures/7/review.json")), "the proof is made");
  const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.deepEqual([review.reason, review.screens.map((one: { name: string; before: string; after: string }) => [one.name, one.before, one.after])], [undefined, [["main", "main-before.png", "main-after.png"]]]);
  assert.equal(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/main-after.png`).endsWith('text = "Lectore"'), true, "the after is the delivery's scene");
  const seen = await checkCaptures({ git, cwd: s.clone, head: s.head, base: "origin/main", folder: "docs/captures/7", proof: proofRef(7), settings });
  assert.equal(seen.kind, "review", "the request shows the images");
});

test("a proof tool written from the contract alone (agents/kitchen/proof-tool.md) passes the pass at once: called as `<command> --gallery .brigade-proof` in the folder, it writes one PNG per screen (#6110)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const tool = join(s.clone, "tool.sh");
  // The sample tool: draws the folder it runs in, the same way on the base and on the head; the arguments are the contract's.
  writeFileSync(tool, `#!/bin/sh\n[ "$1" = "--gallery" ] || exit 2\nmkdir -p "$2" || exit 3\n{ printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\001\\0\\0\\0\\001\\0\\0'; cat "$BRIGADE_WORKTREE/app/vue/card.txt"; } > "$2/card.png"\n`);
  const contract = readFileSync(join(import.meta.dirname, "../../../agents/kitchen/proof-tool.md"), "utf8");
  assert.match(contract, /<command> --gallery \.brigade-proof/);
  const run: ProofRun = async (folder) => {
    mkdirSync(join(folder, PROOF_DIR), { recursive: true });
    mkdirSync(join(folder, "app/vue"), { recursive: true });
    writeFileSync(join(folder, "app/vue/card.txt"), folder === s.folders.base ? "one\n" : "two\n");
    try {
      execFileSync("sh", [tool, "--gallery", PROOF_DIR], { cwd: folder, env: { PATH: process.env.PATH ?? "", BRIGADE_WORKTREE: folder }, stdio: "pipe" });
    } catch (error) { return (error as Error).message; }
    return null;
  };
  assert.equal(await s.maker({ run })(s.issue, s.head, s.folders.head), true);
  assert.deepEqual(s.sentBack, []);
  const review = parseReview(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`));
  assert.ok(!("invalid" in review));
  assert.deepEqual((review as { screens: { name: string }[] }).screens.map((one) => one.name), ["card"]);
});

test("a tool still running gives `making` at once, without running it again; once it ends, the proof is made in the review's folder made again, from what the tool drew (#6153)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve)), draw = s.run({ card: { base: "same", head: "other" } });
  const make = s.maker({ run: async (folder, tool) => { await released; return draw(folder, tool); } });
  assert.equal(await make(s.issue, s.head, s.folders.head), "making");
  assert.equal(await make(s.issue, s.head, s.folders.head), "making", "asked again while its tool runs");
  assert.deepEqual(make.making(), [7], "the ticket the kitchen holds");
  release();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual([make.making(), s.runs], [[], ["base", "head"]], "the tool ran once on each side");
  // The review's folder is made again before the proof is used: what the tool drew was read when it ended.
  rmSync(s.folders.head, { recursive: true });
  mkdirSync(s.folders.head);
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  assert.deepEqual(s.runs, ["base", "head"], "not run again");
  assert.deepEqual(JSON.parse(readFileSync(join(s.folders.head, "docs/captures/7/review.json"), "utf8")).screens.map((one: { name: string }) => one.name), ["card"]);
  assert.equal(JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`)).source, s.head);
});

test("a proof whose tool never ends is stopped at its deadline: the review is no longer held, and the pass is launched with an unseen proof that says why (#6201)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const make = s.maker({ run: () => new Promise<string | null>(() => {}), deadlineMs: 30 });
  assert.equal(await make(s.issue, s.head, s.folders.head), "making");
  assert.deepEqual(make.making(), [7], "held while it runs");
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(make.making(), [], "no longer held once the deadline has passed");
  assert.equal(await make(s.issue, s.head, s.folders.head), true, "the pass goes on, with a proof that says it was not made");
  assert.match(JSON.parse(readFileSync(join(s.folders.head, "docs/captures/7/review.json"), "utf8")).reason, /was stopped after/);
});

test("eight deliveries sent to the pass together are proved one after another, each within its own limit, against one render of their base: all eight get their images (#6259)", async () => {
  const s = scene({ "app/vue/card.txt": "two\n" });
  const draw = s.run({ card: { base: "same", head: "other" } }), heads = Array.from({ length: 8 }, (_, i) => join(dirname(s.folders.head), `head-${i}`));
  let running = 0, most = 0;
  // Each render takes 40 ms; the eight together take 360 ms, past the 150 ms limit of one proof, a base and a head.
  const make = s.maker({ deadlineMs: 150, run: async (folder, tool) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 40));
    running--;
    return draw(folder, tool);
  } });
  const issues = heads.map((_, i) => ({ ...s.issue, number: 20 + i }));
  for (const [i, issue] of issues.entries()) { mkdirSync(heads[i] as string); assert.equal(await make(issue, s.head, heads[i] as string), "making"); }
  while (make.making().length > 0) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(most, 1, "never two renders at once");
  assert.deepEqual(s.runs, ["base", ...heads.map(() => "head")], "the base drawn once for the eight");
  for (const [i, issue] of issues.entries()) {
    assert.equal(await make(issue, s.head, heads[i] as string), true);
    const review = JSON.parse(s.sh(s.clone, "show", `${proofRef(issue.number)}:docs/captures/${issue.number}/review.json`));
    assert.deepEqual([review.reason, review.screens.map((one: { name: string; before: string; after: string }) => [one.name, one.before, one.after])], [undefined, [["card", "card-before.png", "card-after.png"]]], `#${issue.number} reaches the chef with its images, none stopped at a limit its queue used up`);
  }
});

// Last in this file: it puts the station's resolver back as it found it, a station that finds the code host.
test("a proof that fails while the station has no network opens no repair ticket, files no defect, tells and sends back nothing: it is made again once the network is back (#6278)", async (t) => {
  t.mock.method(console, "log", () => {});
  const rail = repairs(), brigade = brigadeRailGh(), s = scene({ "app/vue/card.txt": "two\n" });
  station.reach = async () => true;
  await station.round(60_000);
  let lost = true;
  const draw = s.run({ card: { base: "same", head: "other" } });
  // As on the chef's Mac: the base's install cannot resolve the registry, and the station's resolver no longer finds the code host either.
  const run: ProofRun = async (folder, tool) => {
    if (!lost) return draw(folder, tool);
    station.reach = async () => false;
    await station.online();
    return "installing the dependencies failed: npm error code ENOTFOUND\nnpm error getaddrinfo ENOTFOUND registry.npmjs.org";
  };
  const make = s.maker({ run, tickets: rail.tickets, brigade: { ...brigadeRail(brigade.gh, "benomite/espace"), project: async () => "benomite/lectore" } });
  assert.equal(await make(s.issue, s.head, s.folders.head), "making", "the review waits: its proof is made again");
  assert.deepEqual([rail.opened, brigade.tickets, s.comments, s.sentBack], [[], [], [], []], "no repair ticket, no defect, nothing said or sent back");
  lost = false;
  station.reach = async () => true;
  await station.online();
  assert.equal(await make(s.issue, s.head, s.folders.head), true);
  assert.deepEqual(JSON.parse(s.sh(s.clone, "show", `${proofRef(7)}:docs/captures/7/review.json`)).screens.map((one: { name: string }) => one.name), ["card"], "once the network is back the proof has its screens");
  assert.deepEqual([rail.opened, brigade.tickets, s.sentBack], [[], [], []]);
});
