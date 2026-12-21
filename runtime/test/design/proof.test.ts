// The pass makes a review's proof itself (#5981): the review's tool, run on the base and on the head, on a station that has its capability.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { coveredTool, NO_DISPLAY, proofMaker, proofRef, PROOF_DIR, type ProofRun } from "../../src/design/proof.ts";
import { coveringReview, decided, parseReview, reviewsOfOldKeys, type KitchenSettings } from "../../src/shared/design/review-file.ts";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import type { Tool } from "../../src/shared/tools-declaration.ts";
import { PNG_HEADER } from "../support/kitchen-scenes.ts";

const settings = { reviews: reviewsOfOldKeys({ design: "chef", screens: ["app/vue/"] }) };
const TOOL: Tool = { name: "capture", command: "scripts/capture.sh", hosts: [], capability: "navigateur-headless" };
const git: Git = (cwd, args, input, bytes) => gitCli(process.env, cwd)(cwd, args, input, bytes);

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
  const maker = (options: { capabilities?: string[]; run?: ProofRun; settings?: KitchenSettings }) => proofMaker({
    git, clone, base: () => "main", settings: () => options.settings ?? settings, tools: station(options.capabilities ?? ["navigateur-headless"]), ...(options.run === undefined ? {} : { run: options.run }),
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

test("a tool that fails on the base is never shown as «no display»: it is reported on the ticket once, and the pass is launched all the same with an unseen proof that names the failure (#6116, #6128)", async () => {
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
  assert.equal(await make(s.issue, s.head, s.folders.head), false);
  assert.equal(launched, 2);
  assert.equal(await make(s.issue, `${s.head}^{commit}`, s.folders.head), false);
  assert.equal(launched, 4);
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
  assert.equal(await make(s.issue, s.head, s.folders.head), false);
  assert.equal(s.sentBack.length, 1);
  assert.match(s.sentBack[0] as string, /works on the base and fails on this delivery: it exited with 1: syntax error/);
  assert.equal(launched, 2, "launched on the base and the head, not again on the same head");
  assert.deepEqual(s.comments, []);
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
