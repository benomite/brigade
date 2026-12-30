// The design review's limits are one set for the kitchen and the app (spec 8.3, #5125): what one accepts, the other shows and answers.
import { reviewsOfOldKeys } from "../../src/shared/design/review-file.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { readDesign } from "../../../app/src/design-review/read-review.ts";
import { HEAD as APP_HEAD, TICKET, png, requestComment, world, type FakeFile } from "../../../app/test/design-review/fake-design.ts";
import { checkCaptures } from "../../src/design/captures.ts";
import { LIMITS, misleading, pngProblem, visible } from "../../src/shared/design/limits.ts";
import { parseReview, parseSketches, reviewHash } from "../../src/shared/design/review-file.ts";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";

const git: Git = (cwd, args, input, bytes) => gitCli(process.env, cwd)(cwd, args, input, bytes);

test("the limits are those of spec 8.3: 1 MB, 12 screens, 2,000 characters, 4,096 pixels", () => {
  assert.deepEqual({ ...LIMITS }, { imageBytes: 1_048_576, reviewBytes: 1_048_576, audioBytes: 2_097_152, screens: 12, proofSeconds: 600, setupSeconds: 1_800, text: 2_000, side: 4_096, diagramBytes: 32_768, parts: 6, links: 48, answers: 6, line: 200, answer: 60 });
});

test("pngProblem reads the header only: the sides, the signature and the size", () => {
  assert.equal(pngProblem(png(1, 4096, 4096)), null);
  assert.equal(pngProblem(png(1, 1, 1, LIMITS.imageBytes)), null);
  assert.match(pngProblem(png(1, 1, 1, LIMITS.imageBytes + 1)) ?? "", /larger than 1 MB/);
  assert.match(pngProblem(png(1, 4097, 1)) ?? "", /4097x1 pixels/);
  assert.match(pngProblem(png(1, 1, 0)) ?? "", /1x0 pixels/);
  // A header of 4 billion by 4 billion pixels: refused without decoding anything.
  assert.match(pngProblem(png(1, 0xffffffff, 0xffffffff)) ?? "", /4294967295x4294967295/);
  assert.match(pngProblem(png(1).subarray(0, 23)) ?? "", /not a PNG/);
  assert.match(pngProblem(Buffer.from("<svg></svg>".padEnd(40))) ?? "", /not a PNG/);
});

test("hidden, zero-width and direction-changing characters are found, shown by code, and the plain ones are left alone", () => {
  for (const hidden of ["​", "‍", "⁠", "﻿", "‮", "⁦", "­", "\u0000", "\u001b", " ", "\u{e0041}", "ㅤ"]) {
    assert.notEqual(misleading(`a${hidden}b`), null, JSON.stringify(hidden));
    assert.match(visible(`a${hidden}b`), /^a<U\+[0-9A-F]{4,5}>b$/);
  }
  assert.equal(misleading("Écran 🍳 ❤️ 日本語\nline\ttab"), null);
  assert.equal(visible("Écran 🍳\nok"), "Écran 🍳\nok");
  assert.equal(visible("x‮y"), "x<U+202E>y");
});

test("both files refuse a hidden character and a text over the limit, in every text, the same way", () => {
  const source = "a".repeat(40);
  const review = (screen: object, extra: object = {}) => JSON.stringify({ source, screens: [{ name: "n", note: "n", before: null, after: "a.png", ...screen }], ...extra });
  assert.equal("invalid" in parseReview(review({})), false);
  assert.equal("invalid" in parseReview(review({ note: "x".repeat(2000), name: "y".repeat(2000) })), false);
  for (const bad of [review({ name: "a​b" }), review({ note: "a‮b" }), review({ note: "x".repeat(2001) }), review({}, { reason: "a⁦b" }), review({}, { reason: "x".repeat(2001) })]) assert.ok("invalid" in parseReview(bad), bad.slice(0, 80));
  const sketches = (patch: object, question = "Which?") => JSON.stringify({ question, sketches: [{ letter: "A", name: "One", image: "a.png", reason: "r", recommended: true, ...patch }, { letter: "B", name: "Two", image: "b.png", reason: "r", recommended: false }] });
  assert.equal("invalid" in parseSketches(sketches({ name: "x".repeat(2000), reason: "y".repeat(2000) }, "q".repeat(2000))), false);
  for (const bad of [sketches({ name: "a​b" }), sketches({ reason: "a‮b" }), sketches({ reason: "x".repeat(2001) }), sketches({}, "Which⁦?"), sketches({}, "q".repeat(2001))]) assert.ok("invalid" in parseSketches(bad), bad.slice(0, 80));
});

// A real repository holding a review at every limit, checked by the kitchen, then read by the app from a fake GitHub holding the same files.
test("a review at every limit (12 screens, 2,000-character texts, a 1 MB image of 4,096 x 4,096, a 1 MB review.json) passes the kitchen and is shown by the app", async () => {
  const dir = mkdtempSync(join(tmpdir(), "limits-"));
  const sh = (...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" }).toString().trim();
  const write = (path: string, content: string | Buffer) => (mkdirSync(dirname(join(dir, path)), { recursive: true }), writeFileSync(join(dir, path), content));
  sh("init", "-q", "-b", "main");
  write("app/vue/card.txt", "one\n");
  sh("add", "-A");
  sh("commit", "-qm", "seed");
  sh("checkout", "-q", "-b", "feature");
  write("app/vue/card.txt", "two\n");
  sh("add", "-A");
  sh("commit", "-qm", "screen");
  const source = sh("rev-parse", "HEAD");
  const folder = `docs/captures/${TICKET}`;
  const long = (letter: string) => letter.repeat(LIMITS.text);
  const screens = Array.from({ length: LIMITS.screens }, (_, i) => ({ name: long("é"), note: long("n"), before: i === 0 ? null : `b${i}.png`, after: `a${i}.png` }));
  const files: Record<string, Buffer | string> = {};
  const images = new Map<string, Buffer>();
  for (const [i, screen] of screens.entries()) for (const name of [screen.before, screen.after]) if (name !== null) images.set(name, i === 0 && name === screen.after ? png(i, LIMITS.side, LIMITS.side, LIMITS.imageBytes) : png(i + 1, LIMITS.side, LIMITS.side));
  const text = JSON.stringify({ source, screens, reason: long("r") });
  const reviewJson = text + " ".repeat(LIMITS.reviewBytes - Buffer.byteLength(text));
  assert.equal(Buffer.byteLength(reviewJson), LIMITS.reviewBytes);
  files[`${folder}/review.json`] = reviewJson;
  for (const [name, bytes] of images) files[`${folder}/${name}`] = bytes;
  for (const [path, content] of Object.entries(files)) write(path, content);
  sh("add", "-A");
  sh("commit", "-qm", "captures");
  const head = sh("rev-parse", "HEAD");

  const checked = await checkCaptures({ git, cwd: dir, head: source, base: "main", folder, settings: { reviews: reviewsOfOldKeys({ design: "chef", screens: ["app/vue/"] }) }, proof: head });
  assert.equal(checked.kind, "review", JSON.stringify(checked));
  if (checked.kind !== "review") return;

  const blob = (name: string) => sh("rev-parse", `${head}:${folder}/${name}`);
  const fake: Record<string, FakeFile> = { "review.json": { sha: blob("review.json"), content: reviewJson } };
  for (const [name, bytes] of images) fake[name] = { sha: blob(name), content: bytes };
  const w = world({ files: fake, comments: [requestComment(5, { kind: "review", pr: 12, head: APP_HEAD, images: checked.images, change: "none" })] });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "review", JSON.stringify(seen).slice(0, 300));
  if (seen.kind !== "review") return;
  assert.equal(seen.screens.length, LIMITS.screens);
  assert.ok(seen.screens.every((one) => one.name.length === LIMITS.text && one.note.length === LIMITS.text && (one.after !== null && "data" in one.after)));
});

test("an image the kitchen refuses for its sides is refused by the app too, before it is shown", async () => {
  const files = { "review.json": { sha: "c1", content: JSON.stringify({ source: "d".repeat(40), screens: [{ name: "n", note: "n", before: null, after: "b1.png" }] }) }, "b1.png": { sha: "b1", content: png(1, LIMITS.side + 1, 10) } };
  const hash = await reviewHash({ source: "d".repeat(40), screens: [{ name: "n", note: "n", before: null, after: "b1.png" }] }, new Map([["b1.png", "b1"]]));
  const again = world({ files, comments: [requestComment(5, { kind: "review", pr: 12, head: APP_HEAD, images: hash, change: "none" })] });
  const seen = await readDesign({ repository: again.repository, ticket: TICKET, read: again.read });
  assert.ok("refused" in seen && /b1\.png is a PNG of 4097x10 pixels/.test(seen.refused), JSON.stringify(seen));
});
