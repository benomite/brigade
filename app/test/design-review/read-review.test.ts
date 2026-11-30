// The app reads a design request from GitHub (spec 8.4 to 8.6, 9): the folder at the request's head, each blob once, the limits of
// spec 8.3, and the `images` hash computed again from the blob IDs read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readDesign } from "../../src/design-review/read-review.ts";
import { sketchesHash, reviewHash } from "../../../runtime/src/design/review-file.ts";
import { HEAD, TICKET, png, requestComment, world, type FakeFile } from "./fake-design.ts";

// Fixed values of runtime/test/design/review-file.test.ts, computed outside the code: blob IDs b1, b2.
const HASH_ECRAN = "605a85c28bed860f1748397a90025caa93ceb52903b94966ee99f35ff216c1f3";
const HASH_SAME = "e3b1eeb201b901d03912f2e79deb5bcfc52271612cbc3db5985039573c0230f7";
const HASH_SKETCHES = "7050c806397bedd867b6929edf284bb9430c3dc1fdb7dfd66c490fba0f1111c0";
const SOURCE = "d".repeat(40);
const json = (value: unknown, sha: string): FakeFile => ({ sha, content: JSON.stringify(value) });
const reviewOf = (screens: unknown[]) => ({ source: SOURCE, screens });
const request = (images: string) => ({ kind: "review" as const, pr: 12, head: HEAD, images, change: "none" });
const files = (review: unknown, extra: Record<string, FakeFile> = {}) => ({ "review.json": json(review, "c1"), "b1.png": { sha: "b1", content: png(1) }, "b2.png": { sha: "b2", content: png(2) }, ...extra });

test("a review is read: the hash matches the fixed value, with accents, an emoji and a URL in the texts", async () => {
  const w = world({ files: files(reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "b1.png" }])), comments: [requestComment(5, request(HASH_ECRAN))] });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "review", JSON.stringify(seen));
  if (seen.kind !== "review") return;
  assert.equal(seen.screens[0]?.name, "Écran 🍳");
  assert.deepEqual(seen.screens[0]?.after, { data: `data:image/png;base64,${png(1).toString("base64")}` });
  assert.equal(seen.screens[0]?.before, null);
  assert.equal(seen.title, "Saved cards");
  assert.equal(seen.asked, "- Cards are saved.");
  assert.equal(seen.prUrl, `https://github.com/${w.repository}/pull/12`);
  assert.match(seen.reasons, /^Parked for the chef: the pass approved PR #12/);
  assert.doesNotMatch(seen.reasons, /brigade:design-review/);
});

test("two screens with the same name hash to the fixed value, and every path called is the project's own, whatever the names and notes say", async () => {
  const note = "see https://evil.example/x.png and /repos/other/repo/contents";
  const w = world({ files: files(reviewOf([{ name: "Same", note: "n", before: null, after: "b1.png" }, { name: "Same", note, before: null, after: "b2.png" }])), comments: [requestComment(5, request("0".repeat(64)))] });
  // The note is part of the hash: the fixed value (note "n" twice) is checked below, this one only proves where the paths go.
  await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok(w.calls.length > 0 && w.calls.every(({ path }) => path.startsWith(`/repos/${w.repository}/`)), JSON.stringify(w.calls));
  const same = world({ files: files(reviewOf([{ name: "Same", note: "n", before: null, after: "b1.png" }, { name: "Same", note: "n", before: null, after: "b2.png" }])), comments: [requestComment(5, request(HASH_SAME))] });
  const seen = await readDesign({ repository: same.repository, ticket: TICKET, read: same.read });
  assert.ok("kind" in seen && seen.kind === "review" && seen.screens.length === 2, JSON.stringify(seen));
});

test("a second reading makes no new blob call", async () => {
  const w = world({ files: files(reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "b1.png" }])), comments: [requestComment(5, request(HASH_ECRAN))] });
  await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  const first = w.calls.filter(({ path }) => path.includes("/git/blobs/")).length;
  assert.equal(first, 2);
  await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.equal(w.calls.filter(({ path }) => path.includes("/git/blobs/")).length, first);
});

test("sketches are read at the fixed hash, from the sketches folder", async () => {
  const sketches = { question: "Which?", sketches: [{ letter: "A", name: "One", image: "a.png", reason: "r", recommended: true }, { letter: "B", name: "Two", image: "b.png", reason: "r2", recommended: false }] };
  const w = world({ sketches: true, files: { "sketches.json": json(sketches, "c2"), "a.png": { sha: "b1", content: png(1) }, "b.png": { sha: "b2", content: png(2) } }, comments: [requestComment(5, { kind: "sketches", head: HEAD, images: HASH_SKETCHES }, "Parked for the chef: a direction is needed.")] });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "sketches", JSON.stringify(seen));
  if (seen.kind !== "sketches") return;
  assert.deepEqual(seen.sketches.map((one) => [one.letter, one.recommended, "data" in one.image]), [["A", true, true], ["B", false, true]]);
  assert.equal(seen.question, "Which?");
  assert.equal(seen.issueUrl, `https://github.com/${w.repository}/issues/${TICKET}`);
  assert.equal(await sketchesHash({ question: "Which?", sketches: sketches.sketches as never }, new Map([["a.png", "b1"], ["b.png", "b2"]])), HASH_SKETCHES);
});

const refusedWith = async (extra: Record<string, FakeFile>, images = HASH_ECRAN, review: unknown = reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "b1.png" }])) => {
  const w = world({ files: files(review, extra), comments: [requestComment(5, request(images))] });
  return { seen: await readDesign({ repository: w.repository, ticket: TICKET, read: w.read }), w };
};

test("a different hash, an invalid file, text renamed .png, a link, a file too large or a missing file is refused", async () => {
  for (const [what, run] of [
    ["another hash", () => refusedWith({}, "f".repeat(64))],
    ["an image changed after the request", () => refusedWith({ "b1.png": { sha: "b9", content: png(1) } })],
    ["an invalid description", () => refusedWith({ "review.json": { sha: "c1", content: "{" } })],
    ["text renamed .png", () => refusedWith({ "b1.png": { sha: "b1", content: "not an image" } })],
    ["a symbolic link", () => refusedWith({ "b1.png": { sha: "b1", content: png(1), type: "symlink" } })],
    ["a blob over 1 MB behind a small size", () => refusedWith({ "b1.png": { sha: "b1", content: Buffer.concat([png(1), Buffer.alloc(1_048_577)]), size: 9 } })],
    ["a file over 1 MB", () => refusedWith({ "b1.png": { sha: "b1", content: png(1), size: 1_048_577 } })],
    ["a missing file", () => refusedWith({}, HASH_ECRAN, reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "nope.png" }]))],
    ["a name that leaves the folder", () => refusedWith({}, HASH_ECRAN, reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "../b1.png" }]))],
  ] as const) {
    const { seen } = await run();
    assert.ok("refused" in seen, `${what} was shown`);
  }
});

test("an image that cannot be read gives an error for that image only, and a retry reads it alone", async () => {
  const review = reviewOf([{ name: "Same", note: "n", before: null, after: "b1.png" }, { name: "Same", note: "n", before: null, after: "b2.png" }]);
  const w = world({ files: files(review), comments: [requestComment(5, request(HASH_SAME))] });
  w.state.blobFails.add("b2");
  const first = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in first && first.kind === "review");
  if (first.kind !== "review") return;
  assert.ok("data" in (first.screens[0]?.after ?? {}) && "error" in (first.screens[1]?.after ?? {}));
  w.state.blobFails.clear();
  const before = w.calls.length;
  const second = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in second && second.kind === "review" && second.screens.every((one) => "data" in (one.after ?? {})));
  assert.deepEqual(w.calls.slice(before).filter(({ path }) => path.includes("/git/blobs/")).map(({ path }) => path.split("/").pop()), ["b2"]);
});

test("a request from an untrusted author, in a quote, or replaced by a newer kitchen comment is not waiting", async () => {
  const asked = request(HASH_ECRAN);
  const marker = requestComment(5, asked).body;
  for (const comments of [[{ ...requestComment(5, asked), author_association: "NONE" }], [{ ...requestComment(5, asked), body: marker.split("\n").map((line) => `> ${line}`).join("\n") }], [requestComment(5, asked), { id: 6, body: "Parked for the chef: refused by the pass.", author_association: "OWNER", created_at: "x" }]]) {
    const w = world({ files: files(reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "b1.png" }])), comments });
    assert.ok("refused" in (await readDesign({ repository: w.repository, ticket: TICKET, read: w.read })));
  }
  assert.equal(await reviewHash({ source: SOURCE, screens: [{ name: "Écran 🍳", note: "n", before: null, after: "b1.png" }] }, new Map([["b1.png", "b1"]])), HASH_ECRAN);
});
