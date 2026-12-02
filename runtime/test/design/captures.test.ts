import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { capturesGate, capturesOfBody, checkCaptures, checkChosen, checkSketches, sketchesDelivery } from "../../src/design/captures.ts";
import { SKETCHES_OPENING } from "../../src/design/decisions.ts";
import { answerBody, requestMarker, reviewHash, type KitchenSettings } from "../../src/design/review-file.ts";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";
import { GitTimeout } from "../../src/worktree-git.ts";
import type { Issue } from "../../src/kitchen/decide.ts";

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
const chef: KitchenSettings = { risk: [], release: "auto", design: "chef", screens: ["app/vue/"] };
// Each call is given the clone it runs in.
const git: Git = (cwd, args, input, bytes) => gitCli(process.env, cwd)(cwd, args, input, bytes);

// A real repository: `main` with a screen file, and a branch `feature` that changes it.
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
  sh("init", "-q", "-b", "main");
  commit("seed", { "README": "hi\n", "app/vue/card.txt": "one\ntwo\nthree\n", "app/vue/list.txt": "a\n", "src/code.txt": "x\n", "src/big.txt": "1\n2\n3\n4\n5\n" });
  sh("checkout", "-q", "-b", "feature");
  const review = (source: string, extra: object = {}) => JSON.stringify({ source, screens: [{ name: "Card", note: "Shows the error.", before: "before.png", after: "after.png" }], ...extra });
  const captures = (source: string, files: Record<string, string | Buffer> = {}) => ({ [`${FOLDER}/review.json`]: review(source), [`${FOLDER}/before.png`]: PNG, [`${FOLDER}/after.png`]: PNG, ...files });
  const check = (settings: KitchenSettings = chef, required?: boolean) => checkCaptures({ git, cwd: dir, head: sh("rev-parse", "HEAD"), base: "main", folder: FOLDER, settings, ...(required === undefined ? {} : { required }) });
  return { dir, sh, write, commit, record, captures, check, review };
}
const bad = (result: { kind: string; reason?: string }, ...words: RegExp[]) => {
  assert.equal(result.kind, "bad", JSON.stringify(result));
  for (const word of words) assert.match(result.reason ?? "", word);
};

test("in `auto`, the result is always `not-needed`, even with a screen changed and no file", async () => {
  const r = repo();
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  assert.deepEqual(await r.check({ ...chef, design: "auto" }), { kind: "not-needed" });
  assert.deepEqual(await r.check({ ...chef, design: "auto" }, true), { kind: "not-needed" });
});

test("in `chef`, a change outside `screens` needs nothing; an empty `screens` needs the file; a change in `screens` needs it too", async () => {
  const r = repo();
  r.commit("code", { "src/code.txt": "y\n" });
  assert.deepEqual(await r.check(), { kind: "not-needed" });
  bad(await r.check({ ...chef, screens: [] }), new RegExp(`${FOLDER}/review.json is missing`));
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  bad(await r.check(), new RegExp(`${FOLDER}/review.json is missing`));
});

test("`required` asks for the file whatever the diff", async () => {
  const r = repo();
  r.commit("code", { "src/code.txt": "y\n" });
  bad(await r.check(chef, true), /review\.json is missing/);
  assert.deepEqual(await r.check(chef, false), { kind: "not-needed" });
});

test("a valid review gives the hash `reviewHash` computes; no screens gives `no-change` with its reason", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.commit("captures", r.captures(source));
  const result = await r.check();
  assert.equal(result.kind, "review");
  if (result.kind !== "review") return;
  const blob = r.sh("rev-parse", `HEAD:${FOLDER}/after.png`);
  assert.equal(result.images, await reviewHash(result.review, new Map([["before.png", blob], ["after.png", blob]])));
  r.commit("none", { [`${FOLDER}/review.json`]: JSON.stringify({ source, screens: [], reason: "Only the copy of a log line changes." }) });
  assert.deepEqual(await r.check(), { kind: "no-change", reason: "Only the copy of a log line changes." });
});

test("when captures are not needed, a `review.json` is still checked: valid gives its result, invalid is `bad`", async () => {
  const r = repo();
  const source = r.commit("code", { "src/code.txt": "y\n" });
  r.commit("captures", r.captures(source));
  assert.equal((await r.check()).kind, "review");
  r.commit("broken", { [`${FOLDER}/review.json`]: "{ not json" });
  bad(await r.check(), /review\.json is invalid/);
});

test("text renamed .png, a link, an executable, an image over 1 MB and a missing image are each bad, naming the file", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.commit("text", r.captures(source, { [`${FOLDER}/after.png`]: "just text, not an image" }));
  bad(await r.check(), /docs\/captures\/7\/after\.png is not a PNG/);
  r.commit("long", r.captures(source, { [`${FOLDER}/after.png`]: Buffer.concat([PNG, Buffer.alloc(1_048_576)]) }));
  bad(await r.check(), /after\.png is over 1 MB/);
  r.commit("exact", r.captures(source, { [`${FOLDER}/after.png`]: Buffer.concat([PNG, Buffer.alloc(1_048_576 - PNG.length)]) }));
  assert.equal((await r.check()).kind, "review");
  r.record(`${FOLDER}/after.png`, "100755", PNG, "exec");
  bad(await r.check(), /after\.png is not a regular file \(mode 100755/);
  r.record(`${FOLDER}/after.png`, "120000", "/etc/hostname", "link");
  bad(await r.check(), /after\.png is not a regular file \(mode 120000/);
  r.sh("rm", "-q", "-f", `${FOLDER}/after.png`);
  r.sh("commit", "-qm", "gone");
  bad(await r.check(), /docs\/captures\/7\/after\.png is missing/);
});

test("the sides are read from the PNG header: 4096 by 4096 is accepted; 4097, a zero side or a header cut short is refused, naming the file", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const put = (name: string, bytes: Buffer) => r.commit(name, r.captures(source, { [`${FOLDER}/after.png`]: bytes }));
  put("limit", png(4096, 4096));
  assert.equal((await r.check()).kind, "review");
  put("wide", png(4097, 10));
  bad(await r.check(), /docs\/captures\/7\/after\.png is a PNG of 4097x10 pixels/);
  put("tall", png(10, 4097));
  bad(await r.check(), /4097/);
  put("flat", png(0, 10));
  bad(await r.check(), /0x10/);
  put("cut", PNG.subarray(0, 20));
  bad(await r.check(), /after\.png is not a PNG image/);
});

test("review.json over 1 MB is refused before it is read; at 1 MB exactly it is read; text hiding or too long is invalid", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const text = r.review(source);
  r.commit("exact", r.captures(source, { [`${FOLDER}/review.json`]: text + " ".repeat(1_048_576 - text.length) }));
  assert.equal((await r.check()).kind, "review");
  r.commit("long", r.captures(source, { [`${FOLDER}/review.json`]: text + " ".repeat(1_048_577 - text.length) }));
  bad(await r.check(), /review\.json is over 1 MB/);
  r.commit("zero-width", r.captures(source, { [`${FOLDER}/review.json`]: r.review(source, { screens: [{ name: "Card\u200b", note: "n", before: null, after: "after.png" }] }) }));
  bad(await r.check(), /review\.json is invalid/, /U\+200B/);
  r.commit("rtl", r.captures(source, { [`${FOLDER}/review.json`]: r.review(source, { screens: [{ name: "Card", note: "gpj.exe\u202e", before: null, after: "after.png" }] }) }));
  bad(await r.check(), /U\+202E/);
  r.commit("wordy", r.captures(source, { [`${FOLDER}/review.json`]: r.review(source, { screens: [{ name: "Card", note: "x".repeat(2001), before: null, after: "after.png" }] }) }));
  bad(await r.check(), /2001 characters: at most 2000/);
});

test("a later commit in `screens` makes the captures old; one outside `screens` does not; new captures with a new source are accepted", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.commit("captures", r.captures(source));
  r.commit("outside", { "src/code.txt": "z\n" });
  assert.equal((await r.check()).kind, "review");
  const later = r.commit("screen again", { "app/vue/list.txt": "b\n" });
  bad(await r.check(), /out of date.*app\/vue\/list\.txt/);
  r.commit("captures again", r.captures(later));
  assert.equal((await r.check()).kind, "review");
});

test("with an empty `screens`, any commit outside the folder makes the captures old", async () => {
  const r = repo();
  const source = r.commit("code", { "src/code.txt": "y\n" });
  r.commit("captures", r.captures(source));
  assert.equal((await r.check({ ...chef, screens: [] })).kind, "review");
  r.commit("more code", { "src/code.txt": "z\n" });
  bad(await r.check({ ...chef, screens: [] }), /out of date/);
});

// `main` moves on, and the branch is updated from it.
const advance = (r: ReturnType<typeof repo>, files: Record<string, string>) => {
  r.sh("checkout", "-q", "main");
  r.commit("main moves", files);
  r.sh("checkout", "-q", "feature");
};
const mergeMain = (r: ReturnType<typeof repo>) => r.sh("merge", "-q", "--no-edit", "main");

test("a clean merge from the base that changes `screens` is accepted", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "one\ntwo\nthree\nchanged\n" });
  r.commit("captures", r.captures(source));
  advance(r, { "app/vue/list.txt": "from main\n" });
  mergeMain(r);
  assert.equal((await r.check()).kind, "review");
});

test("a merge with a resolved conflict in `screens` is bad", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "one\ntwo\nbranch\n" });
  r.commit("captures", r.captures(source));
  advance(r, { "app/vue/card.txt": "one\ntwo\nmain\n" });
  assert.throws(() => r.sh("merge", "--no-edit", "main"));
  r.write("app/vue/card.txt", "one\ntwo\nresolved\n");
  r.sh("add", "-A");
  r.sh("commit", "-qm", "resolve");
  bad(await r.check(), /out of date.*merge .* not a clean merge/);
});

test("a merge with an extra edit in `screens` inside it is bad", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "one\ntwo\nbranch\n" });
  r.commit("captures", r.captures(source));
  advance(r, { "app/vue/list.txt": "from main\n" });
  r.sh("merge", "--no-commit", "--no-ff", "main");
  r.write("app/vue/extra.txt", "sneaked in\n");
  r.sh("add", "-A");
  r.sh("commit", "-qm", "merge with an edit");
  bad(await r.check(), /out of date.*app\/vue\/extra\.txt/);
});

test("a `source` that is not on the branch is bad", async () => {
  const r = repo();
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const main = r.sh("rev-parse", "main");
  r.sh("checkout", "-q", "main");
  const elsewhere = r.commit("elsewhere", { "src/code.txt": "q\n" });
  r.sh("checkout", "-q", "feature");
  r.commit("captures", r.captures(elsewhere));
  bad(await r.check(), /out of date.*"source" .* is not a commit of this branch/);
  r.commit("captures", r.captures("f".repeat(40)));
  bad(await r.check(), /out of date/);
  assert.notEqual(main, elsewhere);
});

test("the files are read from the commit, never from the worktree", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.commit("captures", r.captures(source));
  r.write(`${FOLDER}/after.png`, "overwritten in the worktree, not committed");
  r.write(`${FOLDER}/extra.png`, PNG);
  assert.equal((await r.check()).kind, "review");
});

test("`Captures of epic #N` counts alone on its line, outside quotes and code blocks", () => {
  assert.equal(capturesOfBody("Epic: #7\n\nCaptures of epic #7\n"), 7);
  assert.equal(capturesOfBody("Captures of epic #12  \r\nDepends on #3"), 12);
  for (const body of ["> Captures of epic #7", "```\nCaptures of epic #7\n```", "    Captures of epic #7", "Take Captures of epic #7 please", "Captures of epic #7 and more", "captures of epic #7", ""]) assert.equal(capturesOfBody(body), undefined, body);
  assert.equal(capturesOfBody("```\nx\n```\nCaptures of epic #8"), 8);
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
  // The epic's final review counts neither as a capture.
  r.commit("direction back and captures", { [`${FOLDER}/direction.md`]: "B.\n", ...r.captures("0".repeat(40)) });
  const source = r.sh("rev-parse", "HEAD");
  r.commit("captures of the head", r.captures(source));
  const result = await r.check({ ...chef, screens: ["app/vue/"] }, true);
  assert.equal(result.kind, "review", JSON.stringify(result));
});

// #5090: once the head of a delivery is read in its worktree, its captures and sketches are read in the clone.
test("the captures gate and a delivery of sketches run git in the worktree only to read its head, all the rest in the clone", async () => {
  const issue = { number: 7, title: "t", labels: [], trusted: true, dependsOn: [] };
  const inClone = (r: ReturnType<typeof repo>) => {
    r.sh("update-ref", "refs/remotes/origin/main", "main");
    const wt = join(mkdtempSync(join(tmpdir(), "captures-wt-")), "7-github");
    r.sh("worktree", "add", "-q", "--detach", wt, "HEAD");
    const calls: string[] = [];
    const recorded: Git = (cwd, args, input, bytes) => (calls.push(`${cwd === wt ? "worktree" : cwd === r.dir ? "clone" : cwd}: ${args.join(" ")}`), gitCli(process.env, r.dir)(cwd, args, input, bytes));
    return { wt, calls, git: recorded };
  };
  const r = repo();
  const source = r.commit("a screen changes", { "app/vue/card.txt": "one\n" });
  r.commit("its captures", r.captures(source));
  const c = inClone(r), sent: string[] = [];
  const gate = capturesGate({ git: c.git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [], issues: () => [], comments: async () => [], tries: { head: async () => "", comments: async () => [] }, act: { open: async () => 0, comment: async () => "", labels: async () => {} }, sendBack: async (_issue, reason) => { sent.push(reason); }, log: () => {} });
  assert.match((await gate(issue, c.wt)) ?? "", /Les captures de docs\/captures\/7\/ sont valides/, sent.join("\n"));
  assert.deepEqual(c.calls.filter((call) => !call.startsWith("clone: ")), ["worktree: rev-parse HEAD"]);
  assert.ok(c.calls.length > 5, c.calls.join("\n"));

  const s = repo();
  s.commit("sketches", round());
  const d = inClone(s), delivered: string[] = [];
  const sketching = sketchesDelivery({ git: d.git, clone: s.dir, baseFor: () => "main", epicBranches: () => [], comments: async () => [], sendBack: async (_issue, reason) => { delivered.push(`sent back: ${reason}`); }, deliver: async (_issue, worktree, _base, sketches) => { delivered.push(`${worktree === d.wt ? "worktree" : worktree}: ${sketches.question}`); } });
  await sketching(issue, d.wt, "Which layout?");
  assert.deepEqual(delivered, ["worktree: Which layout?"]);
  assert.deepEqual(d.calls.filter((call) => !call.startsWith("clone: ")), ["worktree: rev-parse HEAD"]);
  assert.ok(d.calls.length > 3, d.calls.join("\n"));
});

test("every add, change, delete and rename under `screens` needs captures, whatever side of a rename is in it (#5123)", async () => {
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
    bad(await r.check(), new RegExp(`${FOLDER}/review.json is missing`));
    assert.notEqual((await r.check()).kind, "not-needed", name);
  }
  // A rename wholly outside `screens` needs nothing.
  const outside = repo();
  outside.sh("mv", "src/code.txt", "src/other.txt");
  outside.sh("commit", "-qm", "move");
  assert.deepEqual(await outside.check(), { kind: "not-needed" });
});

test("captures taken before a rename or a delete under `screens` are out of date (#5123)", async () => {
  for (const make of [
    (r: ReturnType<typeof repo>) => (r.sh("mv", "app/vue/card.txt", "src/card.txt"), r.sh("commit", "-qm", "move")),
    (r: ReturnType<typeof repo>) => (r.sh("mv", "src/code.txt", "app/vue/code.txt"), r.sh("commit", "-qm", "move")),
    (r: ReturnType<typeof repo>) => (r.sh("rm", "-q", "app/vue/list.txt"), r.sh("commit", "-qm", "delete")),
  ]) {
    const r = repo();
    const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
    r.commit("captures", r.captures(source));
    assert.equal((await r.check()).kind, "review");
    make(r);
    bad(await r.check(), /out of date/);
  }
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
  await sketching(issue, r.dir, "Which layout?");
  assert.deepEqual(sent, ["the chef already chose direction B: build it and remove the sketches folder; sketches are asked again only if the chef asked for others"]);
  r.sh("rm", "-rq", SKETCHES);
  r.commit("the direction built, without direction.md", { "src/code.txt": "y\n" });
  const gate = capturesGate({ git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [7], issues: () => [], comments: async () => thread, tries: { head: async () => "", comments: async () => [] }, act: { open: async () => 0, comment: async () => "", labels: async () => {} }, sendBack: async (_issue, reason) => { sent.push(reason); }, log: () => {} });
  assert.equal(await gate(issue, r.dir), null);
  assert.match(sent[1] ?? "", /docs\/captures\/7\/direction\.md is missing/);
});

// #5107: captures made old after they were taken, a conflict resolved outside `screens`, and a git stopped at its limit.
test("a merge that resolves a conflict outside `screens` keeps the captures current; one in `screens` makes them old (#5107, 2)", async () => {
  const r = repo();
  const source = r.commit("screen and code", { "app/vue/card.txt": "one\ntwo\nbranch\n", "src/code.txt": "branch\n" });
  r.commit("captures", r.captures(source));
  advance(r, { "src/code.txt": "main\n", "app/vue/list.txt": "from main\n" });
  assert.throws(() => r.sh("merge", "--no-edit", "main"));
  r.write("src/code.txt", "resolved\n");
  r.sh("add", "-A");
  r.sh("commit", "-qm", "resolve outside screens");
  assert.equal((await r.check()).kind, "review");
  advance(r, { "app/vue/card.txt": "one\ntwo\nmain\n" });
  assert.throws(() => r.sh("merge", "--no-edit", "main"));
  r.write("app/vue/card.txt", "one\ntwo\nresolved\n");
  r.sh("add", "-A");
  r.sh("commit", "-qm", "resolve in screens");
  bad(await r.check(), /out of date.*not a clean merge of its parents: it resolves a conflict in app\/vue\/card\.txt/);
});

test("captures made old by a commit or a merge after them are `later`; captures already old when taken are not (#5107, 1)", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "one\ntwo\nbranch\n" });
  r.commit("captures", r.captures(source));
  r.commit("a change asked after them", { "app/vue/list.txt": "b\n" });
  assert.equal((await r.check() as { later?: true }).later, true);
  const merged = repo();
  const at = merged.commit("screen", { "app/vue/card.txt": "one\ntwo\nbranch\n" });
  merged.commit("captures", merged.captures(at));
  advance(merged, { "app/vue/card.txt": "one\ntwo\nmain\n" });
  assert.throws(() => merged.sh("merge", "--no-edit", "main"));
  merged.write("app/vue/card.txt", "one\ntwo\nresolved\n");
  merged.sh("add", "-A");
  merged.sh("commit", "-qm", "a conflict resolved after them");
  assert.equal((await merged.check() as { later?: true }).later, true);
  const old = repo();
  const first = old.commit("screen", { "app/vue/card.txt": "changed\n" });
  old.commit("screen again", { "app/vue/list.txt": "b\n" });
  old.commit("captures of the first commit", old.captures(first));
  const result = await old.check();
  bad(result, /out of date.*app\/vue\/list\.txt/);
  assert.equal("later" in result, false);
});

test("a `merge-base` or a `merge-tree` stopped at its time limit is no answer: the check throws it, never calls the captures old (#5100, #5107)", async () => {
  const stopped = (command: string): Git => (cwd, args, input, bytes) => (args[0] === command ? Promise.reject(new GitTimeout(`git ${command}: stopped after 120 s, its time limit`)) : git(cwd, args, input, bytes));
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "one\ntwo\nbranch\n" });
  r.commit("captures", r.captures(source));
  advance(r, { "app/vue/list.txt": "from main\n" });
  mergeMain(r);
  const head = r.sh("rev-parse", "HEAD");
  for (const command of ["merge-base", "merge-tree"]) {
    await assert.rejects(checkCaptures({ git: stopped(command), cwd: r.dir, head, base: "main", folder: FOLDER, settings: chef }), GitTimeout, command);
  }
  assert.equal((await r.check()).kind, "review");
});

// An epic's final PR (#7) on `feature`, its gate as the kitchen runs it, with what it does on GitHub.
function epicGate(r: ReturnType<typeof repo>, issues: Issue[] = []) {
  r.sh("update-ref", "refs/remotes/origin/main", "main");
  const done: string[] = [];
  const gate = capturesGate({ git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [7], issues: () => issues, comments: async () => [], tries: { head: async () => "", comments: async () => [] },
    act: { open: async (title) => (done.push(`open: ${title}`), 70), comment: async (n, body) => (done.push(`comment #${n}: ${body.slice(0, 40)}`), ""), labels: async (n, add) => { done.push(`labels #${n}: ${add.join(",")}`); } },
    sendBack: async (_issue, reason) => { done.push(`sent back: ${reason}`); }, log: () => {} });
  return { done, run: () => gate({ number: 7, title: "Epic", labels: ["epic", "in-pass"], trusted: true, dependsOn: [] }, r.dir) };
}

test("an epic's captures made old by a later change open one captures ticket at no try; captures old when taken count a try (#5107, 1)", async () => {
  const r = repo();
  const source = r.commit("screen", { "app/vue/card.txt": "changed\n" });
  r.commit("captures", r.captures(source));
  r.commit("the chef's change, merged after them", { "app/vue/list.txt": "b\n" });
  const later = epicGate(r);
  assert.equal(await later.run(), null);
  assert.deepEqual(later.done, ["open: Epic #7: take its captures", "comment #7: The kitchen: the captures are out of dat"]);
  const old = repo();
  const first = old.commit("screen", { "app/vue/card.txt": "changed\n" });
  old.commit("screen again", { "app/vue/list.txt": "b\n" });
  old.commit("captures of the first commit", old.captures(first));
  const counted = epicGate(old);
  assert.equal(await counted.run(), null);
  assert.deepEqual(counted.done, ["comment #7: The kitchen: try 1/3 of this epic's pull", "labels #7: try:1", "open: Epic #7: take its captures", "comment #7: The kitchen: the captures are out of dat"]);
});

test("only a trusted ticket of the epic is its captures ticket: an untrusted one, or one of no epic, does not hold its captures back; an untrusted child is asked none (#5107, 4)", async () => {
  const r = repo();
  r.commit("screen", { "app/vue/card.txt": "changed\n" });
  const ticket = (over: Partial<Issue>): Issue => ({ number: 9, title: "t", labels: [], trusted: true, dependsOn: [], ...over });
  const strangers = epicGate(r, [ticket({ epic: 7, capturesOf: 7, trusted: false }), ticket({ number: 10, capturesOf: 7 })]);
  assert.equal(await strangers.run(), null);
  assert.ok(strangers.done.includes("open: Epic #7: take its captures"), strangers.done.join("\n"));
  const own = epicGate(r, [ticket({ epic: 7, capturesOf: 7 })]);
  assert.equal(await own.run(), null);
  assert.deepEqual(own.done, []);
  // A child that is not trusted is an ordinary child: no captures asked, whatever its body says.
  const child = epicGate(r);
  r.sh("update-ref", "refs/remotes/origin/epic/7", "main");
  const gate = capturesGate({ git, clone: r.dir, base: "main", settings: () => chef, epicBranches: () => [7], issues: () => [], comments: async () => [], tries: { head: async () => "", comments: async () => [] }, act: { open: async () => 0, comment: async () => "", labels: async () => {} }, sendBack: async (_issue, reason) => { child.done.push(reason); }, log: () => {} });
  assert.equal(await gate(ticket({ epic: 7, capturesOf: 7, trusted: false }), r.dir), "");
  assert.equal(await gate(ticket({ epic: 7, capturesOf: 7 }), r.dir), null);
  assert.match(child.done.join("\n"), /docs\/captures\/7\/review\.json is missing/);
});
