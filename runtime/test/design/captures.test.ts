import assert from "node:assert/strict";
import { reviewsOfOldKeys } from "../../src/shared/design/review-file.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { capturesGate, checkCaptures, checkChosen, checkSketches, proofRefusals, sketchesDelivery } from "../../src/design/captures.ts";
import { SKETCHES_OPENING } from "../../src/shared/design/decisions.ts";
import { answerBody, requestMarker, reviewHash, type KitchenSettings } from "../../src/shared/design/review-file.ts";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { GitTimeout } from "../../src/shared/worktree-git.ts";
import type { Issue } from "../../src/kitchen/decide.ts";

test("a refusal that cites only the kitchen's missing proof is told apart from a refusal for the code (#6169)", () => {
  for (const reason of ["docs/captures/6168/review.json is missing: the kitchen's capture proof is absent", "No review.json under docs/captures/12 and no PNG, base or head", "the capture proof (docs/captures/9/review.json) was not found"]) assert.equal(proofRefusals().again(1, "h", reason), true, reason);
  for (const reason of ["the export is missing a test for the second criterion", "src/a.ts swallows the error of the login"]) assert.equal(proofRefusals().again(1, "h", reason), false, reason);
  const refusals = proofRefusals();
  assert.deepEqual([1, 2, 3].map(() => refusals.again(1, "h", "review.json is missing")), [true, true, false]);
});

const FOLDER = "docs/captures/7";
const png = (width: number, height: number, size = 0) => {
  const header = Buffer.alloc(24);
  Buffer.from([0x89]).copy(header);
  header.write("PNG\r\n\x1a\n", 1, "latin1");
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12);
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return Buffer.concat([header, Buffer.alloc(Math.max(0, size - 24), 1)]);
};
const PNG = png(300, 200);
const withScreens = (design: "auto" | "chef", screens: string[]): KitchenSettings => ({ reviews: reviewsOfOldKeys({ design, screens }) });
const chef = withScreens("chef", ["app/vue/"]);
// Each call is given the clone it runs in.
const git: Git = (cwd, args, input, bytes) => gitCli(process.env, cwd)(cwd, args, input, bytes);

// A real repository: `main` with a screen file, and a branch `feature` that changes it. The proof the pass made lives apart, on the branch `proof`.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), "captures-"));
  const sh = (...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" }).toString().trim();
  const write = (path: string, content: string | Buffer) => (mkdirSync(dirname(join(dir, path)), { recursive: true }), writeFileSync(join(dir, path), content));
  const commit = (message: string, files: Record<string, string | Buffer> = {}) => {
    for (const [path, content] of Object.entries(files)) write(path, content);
    sh("add", "-A");
    sh("commit", "-qm", message);
    return sh("rev-parse", "HEAD");
  };
  // Records a file with the given git mode straight in the index: Windows keeps no executable bit or link on disk.
  const record = (path: string, mode: string, content: string | Buffer, message: string) => {
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: dir, input: content, stdio: "pipe" }).toString().trim();
    sh("update-index", "--add", "--cacheinfo", `${mode},${blob},${path}`);
    sh("commit", "-qm", message);
  };
  // The proof's own commit (a root commit holding only these files, as the pass makes it), kept as the branch `proof`; a value may carry its git mode.
  const proof = (files: Record<string, string | Buffer | { mode: string; content: string | Buffer }>) => {
    const env = { ...process.env, GIT_INDEX_FILE: join(dir, ".git", "proof-index") };
    const run = (args: string[], input?: string | Buffer) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", ...args], { cwd: dir, env, input, stdio: "pipe" }).toString().trim();
    rmSync(env.GIT_INDEX_FILE, { force: true });
    for (const [path, value] of Object.entries(files)) {
      const { mode, content } = typeof value === "object" && "mode" in value ? value : { mode: "100644", content: value };
      run(["update-index", "--add", "--cacheinfo", `${mode},${run(["hash-object", "-w", "--stdin"], content)},${path}`]);
    }
    const commit = run(["commit-tree", run(["write-tree"]), "-m", "proof"]);
    for (const ref of ["refs/heads/proof", "refs/brigade/proof/7"]) run(["update-ref", ref, commit]);
  };
  sh("init", "-q", "-b", "main");
  commit("seed", { "README": "hi\n", "app/vue/card.txt": "one\ntwo\nthree\n", "app/vue/list.txt": "a\n", "src/code.txt": "x\n", "src/big.txt": "1\n2\n3\n4\n5\n" });
  sh("checkout", "-q", "-b", "feature");
  const review = (source: string, extra: object = {}) => JSON.stringify({ source, screens: [{ name: "Card", note: "Shows the error.", before: "before.png", after: "after.png" }], ...extra });
  const captures = (source: string, files: Record<string, string | Buffer> = {}) => ({ [`${FOLDER}/review.json`]: review(source), [`${FOLDER}/before.png`]: PNG, [`${FOLDER}/after.png`]: PNG, ...files });
  const check = (settings: KitchenSettings = chef) => checkCaptures({ git, cwd: dir, head: sh("rev-parse", "HEAD"), base: "main", folder: FOLDER, settings, proof: "proof" });
  return { dir, sh, write, commit, record, proof, captures, check, review };
}
const bad = (result: { kind: string; reason?: string }, ...words: RegExp[]) => {
  assert.equal(result.kind, "bad", JSON.stringify(result));
  for (const word of words) assert.match(result.reason ?? "", word);
};

test("in `auto`, the result is always `not-needed`, even with a screen changed and no proof", async () => {
  const r = repo();
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  assert.deepEqual(await r.check(withScreens("auto", ["app/vue/"])), { kind: "not-needed" });
});

test("in `chef`, a change outside `screens` needs no proof; an empty `screens` needs it; a change in `screens` needs it too", async () => {
  const r = repo();
  r.commit("code", { "src/code.txt": "y\n" });
  assert.deepEqual(await r.check(), { kind: "not-needed" });
  bad(await r.check(withScreens("chef", [])), /the pass has not made the proof of this delivery/);
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  bad(await r.check(), /the pass has not made the proof of this delivery/);
});

test("a change under any docs/captures/ folder alone needs no proof, as the pass's proof maker reads it: the review is launched, not held for a proof nobody makes (#6104)", async () => {
  const r = repo();
  r.commit("captures", { "docs/captures/9/review.json": "{}\n" });
  assert.deepEqual(await r.check(withScreens("chef", [])), { kind: "not-needed" });
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  bad(await r.check(withScreens("chef", [])), /the pass has not made the proof of this delivery/);
});

test("a valid proof gives the hash `reviewHash` computes; no screens gives `no-change` with its reason", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.proof(r.captures(source));
  const result = await r.check();
  assert.equal(result.kind, "review");
  if (result.kind !== "review") return;
  const blob = r.sh("rev-parse", `proof:${FOLDER}/after.png`);
  assert.equal(result.images, await reviewHash(result.review, new Map([["before.png", blob], ["after.png", blob]])));
  r.proof({ [`${FOLDER}/review.json`]: JSON.stringify({ source, screens: [], reason: "Only the copy of a log line changes." }) });
  assert.deepEqual(await r.check(), { kind: "no-change", reason: "Only the copy of a log line changes." });
});

test("a proof is for the head it was made at: another head, a head that moved, or no proof at all is bad; a delivery that needs none is not asked", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.proof(r.captures("f".repeat(40)));
  bad(await r.check(), /the proof was made for ffffffffff, not for/, /the pass makes it again/);
  r.proof(r.captures(source));
  assert.equal((await r.check()).kind, "review");
  // The branch moves: a commit of the cook, or a clean update from the base. Either way the pass makes the proof again.
  r.commit("screen again", { "app/vue/list.txt": "b\n" });
  bad(await r.check(), /not for/);
  r.sh("update-ref", "-d", "refs/heads/proof");
  bad(await r.check(), /the pass has not made the proof of this delivery/);
  const outside = repo();
  outside.commit("code", { "src/code.txt": "y\n" });
  outside.proof(outside.captures("f".repeat(40)));
  assert.deepEqual(await outside.check(), { kind: "not-needed" });
});

test("text renamed .png, a link, an executable, an image over 1 MB and a missing image are each bad, naming the file", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const proof = (files: Record<string, string | Buffer | { mode: string; content: string | Buffer }>) => r.proof(r.captures(source, files as Record<string, string | Buffer>));
  proof({ [`${FOLDER}/after.png`]: "just text, not an image" });
  bad(await r.check(), /docs\/captures\/7\/after\.png is not a PNG/);
  proof({ [`${FOLDER}/after.png`]: Buffer.concat([PNG, Buffer.alloc(1_048_576)]) });
  bad(await r.check(), /after\.png is over 1 MB/);
  proof({ [`${FOLDER}/after.png`]: Buffer.concat([PNG, Buffer.alloc(1_048_576 - PNG.length)]) });
  assert.equal((await r.check()).kind, "review");
  proof({ [`${FOLDER}/after.png`]: { mode: "100755", content: PNG } });
  bad(await r.check(), /after\.png is not a regular file \(mode 100755/);
  proof({ [`${FOLDER}/after.png`]: { mode: "120000", content: "/etc/hostname" } });
  bad(await r.check(), /after\.png is not a regular file \(mode 120000/);
  r.proof({ [`${FOLDER}/review.json`]: r.review(source), [`${FOLDER}/before.png`]: PNG });
  bad(await r.check(), /docs\/captures\/7\/after\.png is missing/);
});

test("the sides are read from the PNG header: 4096 by 4096 is accepted; 4097, a zero side or a header cut short is refused, naming the file", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const put = (bytes: Buffer) => r.proof(r.captures(source, { [`${FOLDER}/after.png`]: bytes }));
  put(png(4096, 4096));
  assert.equal((await r.check()).kind, "review");
  put(png(4097, 10));
  bad(await r.check(), /docs\/captures\/7\/after\.png is a PNG of 4097x10 pixels/);
  put(png(10, 4097));
  bad(await r.check(), /4097/);
  put(png(0, 10));
  bad(await r.check(), /0x10/);
  put(PNG.subarray(0, 20));
  bad(await r.check(), /after\.png is not a PNG image/);
});

test("review.json over 1 MB is refused before it is read; at 1 MB exactly it is read; text hiding or too long is invalid", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const text = r.review(source);
  const put = (review: string) => r.proof(r.captures(source, { [`${FOLDER}/review.json`]: review }));
  put(text + " ".repeat(1_048_576 - text.length));
  assert.equal((await r.check()).kind, "review");
  put(text + " ".repeat(1_048_577 - text.length));
  bad(await r.check(), /review\.json is over 1 MB/);
  put(r.review(source, { screens: [{ name: "Card\u200b", note: "n", before: null, after: "after.png" }] }));
  bad(await r.check(), /review\.json is invalid/, /U\+200B/);
  put(r.review(source, { screens: [{ name: "Card", note: "gpj.exe\u202e", before: null, after: "after.png" }] }));
  bad(await r.check(), /U\+202E/);
  put(r.review(source, { screens: [{ name: "Card", note: "x".repeat(2001), before: null, after: "after.png" }] }));
  bad(await r.check(), /2001 characters: at most 2000/);
});

test("the proof is read from its own commit, never from the worktree or from captures a cook committed on the delivery's branch", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.proof(r.captures(source));
  r.write(`${FOLDER}/after.png`, "overwritten in the worktree, not committed");
  r.write(`${FOLDER}/extra.png`, PNG);
  assert.equal((await r.check()).kind, "review");
  r.sh("update-ref", "-d", "refs/heads/proof");
  bad(await r.check(), /the pass has not made the proof of this delivery/);
  const cook = repo();
  const head = cook.commit("screen", { "app/vue/card.txt": "changed\n" });
  cook.commit("captures the cook committed", cook.captures(head));
  bad(await cook.check(), /the pass has not made the proof of this delivery/);
});

// Sketches (#4908, spec 8.6): a round read from the commit, in `docs/captures/<n>/sketches`.
const SKETCHES = `${FOLDER}/sketches`;
const sketchesJson = (over: object = {}) => JSON.stringify({ question: "Which layout?", sketches: [
  { letter: "A", name: "Rows", image: "a.png", reason: "Plain.", recommended: false },
  { letter: "B", name: "Cards", image: "b.png", reason: "Roomy.", recommended: true },
], ...over });
const round = (files: Record<string, string | Buffer> = {}) => ({ [`${SKETCHES}/sketches.json`]: sketchesJson(), [`${SKETCHES}/a.png`]: PNG, [`${SKETCHES}/b.png`]: PNG, ...files });
const sketchCheck = (r: ReturnType<typeof repo>) => checkSketches({ git, cwd: r.dir, head: r.sh("rev-parse", "HEAD"), base: "main", folder: SKETCHES });
const badSketch = (result: object, word: RegExp) => assert.match((result as { bad?: string }).bad ?? JSON.stringify(result), word);

test("two valid sketches give the sketches and the hash of what the chef sees; a different image gives another hash", async () => {
  const r = repo();
  r.commit("sketches", round());
  const first = await sketchCheck(r) as { sketches: { question: string; sketches: unknown[] }; images: string };
  assert.equal(first.sketches.question, "Which layout?");
  assert.equal(first.sketches.sketches.length, 2);
  assert.match(first.images, /^[0-9a-f]{64}$/);
  r.commit("another picture", { [`${SKETCHES}/a.png`]: Buffer.concat([PNG, Buffer.from("more")]) });
  assert.notEqual(((await sketchCheck(r)) as { images: string }).images, first.images);
});

test("sketches: code changed beside them, a missing, invalid or one-sketch file, a stray file or a non-PNG are each refused", async () => {
  const r = repo();
  r.commit("sketches and code", { ...round(), "src/code.txt": "y\n" });
  badSketch(await sketchCheck(r), /src\/code\.txt is changed beside the sketches/);
  const missing = repo();
  missing.commit("nothing", { [`${SKETCHES}/a.png`]: PNG });
  badSketch(await sketchCheck(missing), /sketches\.json is missing/);
  const one = repo();
  one.commit("one", round({ [`${SKETCHES}/sketches.json`]: JSON.stringify({ question: "Q?", sketches: [{ letter: "A", name: "Rows", image: "a.png", reason: "", recommended: true }] }) }));
  badSketch(await sketchCheck(one), /sketches\.json is invalid: 2 or 3 sketches are needed/);
  const stray = repo();
  stray.commit("stray", round({ [`${SKETCHES}/notes.txt`]: "hi" }));
  badSketch(await sketchCheck(stray), /notes\.txt is not an image named by sketches\.json/);
  const text = repo();
  text.commit("not a png", round({ [`${SKETCHES}/b.png`]: "<svg/>" }));
  badSketch(await sketchCheck(text), /b\.png is not a PNG image/);
  const gone = repo();
  gone.commit("an image missing", { [`${SKETCHES}/sketches.json`]: sketchesJson(), [`${SKETCHES}/a.png`]: PNG });
  badSketch(await sketchCheck(gone), /b\.png is missing/);
});

test("sketches: an image over 1 MB, a link and an executable are refused", async () => {
  const big = repo();
  big.commit("big", round({ [`${SKETCHES}/b.png`]: Buffer.concat([PNG, Buffer.alloc(1_048_576)]) }));
  badSketch(await sketchCheck(big), /b\.png is over 1 MB/);
  const link = repo();
  link.commit("link", round());
  link.record(`${SKETCHES}/b.png`, "120000", "a.png", "b becomes a link");
  badSketch(await sketchCheck(link), /b\.png is not a regular file/);
  const exe = repo();
  exe.commit("exe", round());
  exe.record(`${SKETCHES}/b.png`, "100755", PNG, "b is executable");
  badSketch(await sketchCheck(exe), /b\.png is not a regular file \(mode 100755/);
});

test("sketches: a new round replaces the older one in its folder; a file of the older round left behind is refused", async () => {
  const r = repo();
  r.commit("round one", round());
  r.sh("rm", "-q", `${SKETCHES}/b.png`);
  r.commit("round two", { [`${SKETCHES}/sketches.json`]: sketchesJson({ sketches: [
    { letter: "A", name: "Rows", image: "a.png", reason: "Plain.", recommended: true },
    { letter: "B", name: "Tabs", image: "c.png", reason: "Dense.", recommended: false },
  ] }), [`${SKETCHES}/c.png`]: PNG });
  assert.ok("images" in (await sketchCheck(r)));
  r.commit("an old image comes back", { [`${SKETCHES}/b.png`]: PNG });
  badSketch(await sketchCheck(r), /b\.png is not an image named by sketches\.json/);
});

test("after a choice: a `sketches/` folder left is refused; an epic's choice ticket needs direction.md and a PNG direction.png, which the epic's captures ignore", async () => {
  const r = repo();
  const chosen = (direction: boolean) => checkChosen({ git, cwd: r.dir, head: r.sh("rev-parse", "HEAD"), folder: FOLDER, direction });
  r.commit("sketches still there", round());
  assert.match((await chosen(false)) ?? "", /docs\/captures\/7\/sketches\/ is still there/);
  r.sh("rm", "-rq", SKETCHES);
  r.commit("sketches removed");
  assert.equal(await chosen(false), null);
  assert.match((await chosen(true)) ?? "", /direction\.md is missing/);
  r.commit("md only", { [`${FOLDER}/direction.md`]: "Cards, as the chef wrote: \"B\".\n" });
  assert.match((await chosen(true)) ?? "", /direction\.png is missing/);
  r.commit("not a png", { [`${FOLDER}/direction.png`]: "<svg/>" });
  assert.match((await chosen(true)) ?? "", /direction\.png is not a PNG image/);
  r.commit("big", { [`${FOLDER}/direction.png`]: Buffer.concat([PNG, Buffer.alloc(1_048_576)]) });
  assert.match((await chosen(true)) ?? "", /direction\.png is over 1 MB/);
  r.commit("both", { [`${FOLDER}/direction.png`]: PNG });
  assert.equal(await chosen(true), null);
  r.commit("empty md", { [`${FOLDER}/direction.md`]: "  \n" });
  assert.match((await chosen(true)) ?? "", /direction\.md is empty/);
  // The epic's final review counts neither as a proof: the pass's own proof, made at the head, is what it reads.
  r.commit("direction back", { [`${FOLDER}/direction.md`]: "B.\n", "app/vue/card.txt": "the epic changes a screen\n" });
  r.proof(r.captures(r.sh("rev-parse", "HEAD")));
  const result = await r.check();
  assert.equal(result.kind, "review", JSON.stringify(result));
});

// #5218: the head of a delivery is given by the caller (fetched from the ticket repository): captures and sketches are read in the clone alone.
test("the captures gate and a delivery of sketches run their git in the clone alone, at the head they are given", async () => {
  const issue = { number: 7, title: "t", labels: [], trusted: true, dependsOn: [] };
  const inClone = (r: ReturnType<typeof repo>) => {
    r.sh("update-ref", "refs/remotes/origin/main", "main");
    const calls: string[] = [];
    const recorded: Git = (cwd, args, input, bytes) => (calls.push(cwd), gitCli(process.env, r.dir)(cwd, args, input, bytes));
    return { calls, git: recorded };
  };
  const r = repo();
  const source = r.commit("a screen changes", { "app/vue/card.txt": "one\n" });
  r.proof(r.captures(source));
  const c = inClone(r), sent: string[] = [];
  const gate = capturesGate({ git: c.git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [], comments: async () => [], sendBack: async (_issue, reason) => { sent.push(reason); } });
  assert.match((await gate(issue, r.sh("rev-parse", "HEAD"))) ?? "", /La cuisine a fait elle-même la preuve de docs\/captures\/7\/ avec l'outil de la review/, sent.join("\n"));
  assert.deepEqual([...new Set(c.calls)], [r.dir]);
  assert.ok(c.calls.length > 5, c.calls.join("\n"));

  const s = repo();
  s.commit("sketches", round());
  const d = inClone(s), delivered: string[] = [];
  const sketching = sketchesDelivery({ git: d.git, clone: s.dir, baseFor: () => "main", epicBranches: () => [], comments: async () => [], sendBack: async (_issue, reason) => { delivered.push(`sent back: ${reason}`); }, deliver: async (_issue, head, _base, sketches) => { delivered.push(`${head}: ${sketches.question}`); } });
  const head = s.sh("rev-parse", "HEAD");
  await sketching(issue, head, "Which layout?");
  assert.deepEqual(delivered, [`${head}: Which layout?`]);
  assert.deepEqual([...new Set(d.calls)], [s.dir]);
  assert.ok(d.calls.length > 3, d.calls.join("\n"));
});

test("every add, change, delete and rename under `screens` needs a proof, whatever side of a rename is in it (#5123)", async () => {
  const touching: Record<string, (r: ReturnType<typeof repo>) => void> = {
    add: (r) => r.commit("add", { "app/vue/new.txt": "n\n" }),
    change: (r) => r.commit("change", { "app/vue/card.txt": "changed\n" }),
    delete: (r) => (r.sh("rm", "-q", "app/vue/list.txt"), r.sh("commit", "-qm", "delete")),
    "rename out of screens": (r) => (r.sh("mv", "app/vue/card.txt", "src/card.txt"), r.sh("commit", "-qm", "move")),
    "rename into screens": (r) => (r.sh("mv", "src/code.txt", "app/vue/code.txt"), r.sh("commit", "-qm", "move")),
    "rename out with a content change": (r) => (r.sh("mv", "app/vue/card.txt", "src/card.txt"), r.write("src/card.txt", "one\ntwo\nthree\nfour\n"), r.sh("add", "-A"), r.sh("commit", "-qm", "move")),
    "rename into with a content change": (r) => (r.sh("mv", "src/big.txt", "app/vue/big.txt"), r.write("app/vue/big.txt", "1\n2\n3\n4\n5\n6\n"), r.sh("add", "-A"), r.sh("commit", "-qm", "move")),
  };
  for (const [name, make] of Object.entries(touching)) {
    const r = repo();
    make(r);
    bad(await r.check(), /the pass has not made the proof/);
    assert.notEqual((await r.check()).kind, "not-needed", name);
  }
  // A rename wholly outside `screens` needs nothing.
  const outside = repo();
  outside.sh("mv", "src/code.txt", "src/other.txt");
  outside.sh("commit", "-qm", "move");
  assert.deepEqual(await outside.check(), { kind: "not-needed" });
});

// #5129: a newer request to the chef replaces a round of sketches still waiting, never a choice already made.
test("an epic's choice ticket: a choice, then its cook parks for the chef; a delivery without direction.md goes back, and sketches are not asked again", async () => {
  const r = repo();
  const images = "a".repeat(64);
  const thread = [
    `${SKETCHES_OPENING}Which layout?\n\n${requestMarker({ kind: "sketches", head: "1".repeat(40), images })}`,
    answerBody({ decision: "choose", choice: "B", images, text: "B, with a larger title" }),
    "Parked for the chef by its cook: which wording for the empty list?",
  ];
  r.commit("sketches", round());
  const issue = { number: 8, title: "t", labels: [], trusted: true, dependsOn: [], epic: 7 };
  const sent: string[] = [];
  const sketching = sketchesDelivery({ git, clone: r.dir, baseFor: () => "main", epicBranches: () => [7], comments: async () => thread, sendBack: async (_issue, reason) => { sent.push(reason); }, deliver: async () => { sent.push("sketches delivered"); } });
  await sketching(issue, r.sh("rev-parse", "HEAD"), "Which layout?");
  assert.deepEqual(sent, ["the chef already chose direction B: build it and remove the sketches folder; sketches are asked again only if the chef asked for others"]);
  r.sh("rm", "-rq", SKETCHES);
  r.commit("the direction built, without direction.md", { "src/code.txt": "y\n" });
  const gate = capturesGate({ git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [7], comments: async () => thread, sendBack: async (_issue, reason) => { sent.push(reason); } });
  assert.equal(await gate(issue, r.sh("rev-parse", "HEAD")), null);
  assert.match(sent[1] ?? "", /docs\/captures\/7\/direction\.md is missing/);
});

// An epic's final PR (#7) on `feature`, its gate as the kitchen runs it, with what it does on GitHub: nothing, whatever its captures are.
function epicGate(r: ReturnType<typeof repo>) {
  r.sh("update-ref", "refs/remotes/origin/main", "main");
  const done: string[] = [];
  const gate = capturesGate({ git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [7], comments: async () => [], sendBack: async (_issue, reason) => { done.push(`sent back: ${reason}`); } });
  return { done, run: () => gate({ number: 7, title: "Epic", labels: ["epic", "in-pass"], trusted: true, dependsOn: [] }, r.sh("rev-parse", "HEAD")) };
}

test("an epic's final PR is judged with the pass's proof when it is made at its head, and with its change alone otherwise: no ticket takes a proof for it, no try is counted (#5982)", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const none = epicGate(r);
  assert.match((await none.run()) ?? "", /n'est pas utilisable \(the pass has not made the proof.*sans images/);
  r.proof(r.captures(source));
  r.commit("a change after it", { "app/vue/list.txt": "b\n" });
  const old = epicGate(r);
  assert.match((await old.run()) ?? "", /sans images/);
  assert.deepEqual([...none.done, ...old.done], []);
  const good = repo();
  good.proof(good.captures(good.commit("screen", { "app/vue/card.txt": "changed\n" })));
  assert.match((await epicGate(good).run()) ?? "", /a fait elle-même la preuve/);
});

test("an ordinary child of an epic is asked no proof, whatever its body says; a lone ticket with none is judged with an unseen proof, never held, and no cook gets it back (#5982, #6133)", async () => {
  const r = repo();
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.sh("update-ref", "refs/remotes/origin/main", "main");
  r.sh("update-ref", "refs/remotes/origin/epic/7", "main");
  const sent: string[] = [];
  const child = capturesGate({ git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [7], comments: async () => [], sendBack: async (_issue, reason) => { sent.push(reason); } });
  const ticket = (over: Partial<Issue>): Issue => ({ number: 9, title: "t", labels: [], trusted: true, dependsOn: [], ...over });
  assert.equal(await child(ticket({ epic: 7 }), r.sh("rev-parse", "HEAD")), "");
  assert.match(String(await child(ticket({}), r.sh("rev-parse", "HEAD"))), /n'a pas pu faire la preuve.*has not made the proof/);
  assert.deepEqual(sent, []);
});

test("an audio sample is checked like the images: a regular file, within the audio limit (#5983)", async () => {
  const review = (source: string) => JSON.stringify({ source, screens: [{ name: "Voice", note: "n", before: null, after: "after.png", sample: "clip.mp3", build: "https://builds.example/42" }] });
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const put = (clip: string | Buffer | { mode: string; content: string | Buffer }) => r.proof(r.captures(source, { [`${FOLDER}/review.json`]: review(source), [`${FOLDER}/clip.mp3`]: clip as string }));
  put("ID3 a short clip");
  const result = await r.check();
  assert.equal(result.kind, "review", JSON.stringify(result));
  if (result.kind !== "review") return;
  const clip = r.sh("rev-parse", `proof:${FOLDER}/clip.mp3`);
  const after = r.sh("rev-parse", `proof:${FOLDER}/after.png`);
  assert.equal(result.images, await reviewHash(result.review, new Map([["after.png", after], ["clip.mp3", clip as string]])));
  put(Buffer.alloc(2_097_153, 1));
  bad(await r.check(), /clip\.mp3 is over 2 MB/);
  put({ mode: "120000", content: "after.png" });
  bad(await r.check(), /clip\.mp3 is not a regular file/);
});

test("a git stopped at its time limit is no answer: the check throws it, never calls the proof missing", async () => {
  const stopped: Git = (cwd, args, input, bytes) => (args[0] === "ls-tree" ? Promise.reject(new GitTimeout("git ls-tree: stopped after 120 s, its time limit")) : git(cwd, args, input, bytes));
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.proof(r.captures(source));
  await assert.rejects(checkCaptures({ git: stopped, cwd: r.dir, head: source, base: "main", folder: FOLDER, settings: chef, proof: "proof" }), GitTimeout);
});
