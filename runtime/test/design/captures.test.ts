import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { capturesOfBody, checkCaptures } from "../../src/design/captures.ts";
import { reviewHash, type KitchenSettings } from "../../src/design/review-file.ts";
import { gitCli } from "../../src/kitchen/kitchen.ts";

const FOLDER = "docs/captures/7";
const PNG = Buffer.concat([Buffer.from([0x89]), Buffer.from("PNG\r\n\x1a\n"), Buffer.from("fake image data")]);
const chef: KitchenSettings = { risk: [], release: "auto", design: "chef", screens: ["app/vue/"] };
const git = gitCli(process.env);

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
  sh("init", "-q", "-b", "main");
  commit("seed", { "README": "hi\n", "app/vue/card.txt": "one\ntwo\nthree\n", "app/vue/list.txt": "a\n", "src/code.txt": "x\n" });
  sh("checkout", "-q", "-b", "feature");
  const review = (source: string, extra: object = {}) => JSON.stringify({ source, screens: [{ name: "Card", note: "Shows the error.", before: "before.png", after: "after.png" }], ...extra });
  const captures = (source: string, files: Record<string, string | Buffer> = {}) => ({ [`${FOLDER}/review.json`]: review(source), [`${FOLDER}/before.png`]: PNG, [`${FOLDER}/after.png`]: PNG, ...files });
  const check = (settings: KitchenSettings = chef, required?: boolean) => checkCaptures({ git, cwd: dir, head: sh("rev-parse", "HEAD"), base: "main", folder: FOLDER, settings, ...(required === undefined ? {} : { required }) });
  return { dir, sh, write, commit, captures, check, review };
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
  r.write(`${FOLDER}/after.png`, PNG);
  chmodSync(join(r.dir, FOLDER, "after.png"), 0o755);
  r.sh("add", "-A");
  r.sh("commit", "-qm", "exec");
  bad(await r.check(), /after\.png is not a regular file \(mode 100755/);
  r.sh("rm", "-q", "-f", `${FOLDER}/after.png`);
  symlinkSync("/etc/hostname", join(r.dir, FOLDER, "after.png"));
  r.sh("add", "-A");
  r.sh("commit", "-qm", "link");
  bad(await r.check(), /after\.png is not a regular file \(mode 120000/);
  r.sh("rm", "-q", "-f", `${FOLDER}/after.png`);
  r.sh("commit", "-qm", "gone");
  bad(await r.check(), /docs\/captures\/7\/after\.png is missing/);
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
