// The app reads a design request from GitHub (spec 8.4 to 8.6, 9): the folder at the request's head, each blob once, the limits of
// spec 8.3, and the `images` hash computed again from the blob IDs read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readDesign } from "../../src/design-review/read-review.ts";
import { sketchesHash, reviewHash } from "../../../runtime/src/shared/design/review-file.ts";
import { diagramMarker } from "../../../runtime/src/shared/design/diagram.ts";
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

test("the proof the pass made is read at its own commit (refs/brigade/proof/<n>), not at the head the cook delivered", async () => {
  const proof = "f".repeat(40);
  const w = world({ files: files(reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "b1.png" }])), comments: [requestComment(5, request(HASH_ECRAN))], proof });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "review", JSON.stringify(seen));
  assert.ok(w.calls.some((call) => call.path === `/repos/${w.repository}/contents/${w.folder}?ref=${proof}`));
  assert.ok(!w.calls.some((call) => call.path.includes(`ref=${HEAD}`)));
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
  assert.equal(first, 3);
  await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.equal(w.calls.filter(({ path }) => path.includes("/git/blobs/")).length, first);
});

test("sketches are read at the fixed hash, from the sketches folder", async () => {
  const sketches = { question: "Which?", sketches: [{ letter: "A", name: "One", image: "a.png", reason: "r", recommended: true }, { letter: "B", name: "Two", image: "b.png", reason: "r2", recommended: false }] };
  const w = world({ sketches: true, files: { "sketches.json": json(sketches, "c2"), "a.png": { sha: "b1", content: png(1) }, "b.png": { sha: "b2", content: png(2) } }, comments: [requestComment(5, { kind: "sketches", head: HEAD, images: HASH_SKETCHES })] });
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

// A screen's proof beyond its captures (#5983): an image next to its reference, an audio sample with a player, a link to a build.
test("a reference image of the review's rule, an audio sample and a build link are read with the screen, and the hash moves with each", async () => {
  const sound = Buffer.from("ID3 a short clip");
  const screens = [{ name: "Voice", note: "n", before: null, after: "b1.png", sample: "clip.mp3", build: "https://builds.example/app/42" }];
  const blobs = new Map([["b1.png", "b1"], ["clip.mp3", "d1"]]);
  const base = { ".brigade/kitchen.json": JSON.stringify({ reviews: [{ paths: ["docs/"], proof: null, judge: "amel", reference: "docs/other.png" }, { paths: ["app/"], proof: "captures", judge: "chef", reference: "docs/reference.png" }] }), "docs/reference.png": png(2) };
  // The rule of another judge, listed first, declares a reference that does not exist: it is not the one that applies.
  const hash = (review: unknown) => reviewHash(review as never, blobs);
  const images = await hash({ source: SOURCE, screens });
  const w = world({ files: files(reviewOf(screens), { "clip.mp3": { sha: "d1", content: sound } }), base, comments: [requestComment(5, request(images))] });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "review", JSON.stringify(seen));
  if (seen.kind !== "review") return;
  assert.deepEqual(seen.screens[0]?.reference, { data: `data:image/png;base64,${png(2).toString("base64")}` });
  assert.deepEqual(seen.screens[0]?.sample, { data: `data:audio/mp3;base64,${sound.toString("base64")}` });
  assert.equal(seen.screens[0]?.build, "https://builds.example/app/42");
  // m4a plays as audio/mp4.
  const m4a = world({ files: files(reviewOf([{ name: "V", note: "n", before: null, after: null, sample: "clip.m4a" }]), { "clip.m4a": { sha: "d2", content: sound } }), comments: [requestComment(5, request(await reviewHash({ source: SOURCE, screens: [{ name: "V", note: "n", before: null, after: null, sample: "clip.m4a" }] }, new Map([["clip.m4a", "d2"]]))))] });
  const heard = await readDesign({ repository: m4a.repository, ticket: TICKET, read: m4a.read });
  assert.ok("kind" in heard && heard.kind === "review" && heard.screens[0]?.sample !== null && "data" in (heard.screens[0]?.sample ?? {}) && (heard.screens[0]?.sample as { data: string }).data.startsWith("data:audio/mp4;base64,"), JSON.stringify(heard).slice(0, 200));
  for (const change of [{ build: "https://builds.example/app/43" }, { sample: undefined }]) assert.notEqual(await hash({ source: SOURCE, screens: [{ ...screens[0], ...change }] }), images);
  // A request made for another build is no longer the one shown.
  const old = world({ files: files(reviewOf(screens), { "clip.mp3": { sha: "d1", content: sound } }), comments: [requestComment(5, request(await hash({ source: SOURCE, screens: [{ ...screens[0], build: "https://builds.example/app/41" }] })))] });
  assert.ok("refused" in (await readDesign({ repository: old.repository, ticket: TICKET, read: old.read })));
});

test("an audio sample over the limit, or a reference put in review.json, refuses the request", async () => {
  const screens = [{ name: "Voice", note: "n", before: null, after: null, sample: "clip.ogg" }];
  const big = world({ files: files(reviewOf(screens), { "clip.ogg": { sha: "d1", content: "x", size: 2_097_153 } }), comments: [requestComment(5, request("0".repeat(64)))] });
  assert.match(String((await readDesign({ repository: big.repository, ticket: TICKET, read: big.read }) as { refused: string }).refused), /larger than its limit/);
  // A `reference` the delivery puts in review.json is no proof: the file is refused. The rule's own reference is read like the captures: text renamed .png refuses the request.
  const fake = [{ name: "Ref", note: "n", before: null, after: "b1.png", reference: "b2.png" }];
  const w = world({ files: files(reviewOf(fake)), comments: [requestComment(5, request("0".repeat(64)))] });
  const supplied = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("refused" in supplied || supplied.kind !== "review" || supplied.screens[0]?.reference === null, "a reference supplied by the delivery is shown");
  const shot = [{ name: "Ref", note: "n", before: null, after: "b1.png" }];
  const text = world({ files: files(reviewOf(shot)), base: { ".brigade/kitchen.json": JSON.stringify({ reviews: [{ paths: [], proof: "captures", judge: "chef", reference: "docs/ref.png" }] }), "docs/ref.png": "not a png at all, only text" }, comments: [requestComment(5, request(await reviewHash({ source: SOURCE, screens: shot }, new Map([["b1.png", "b1"]]))))] });
  const seen = await readDesign({ repository: text.repository, ticket: TICKET, read: text.read });
  assert.match(String((seen as { refused: string }).refused), /docs\/ref\.png is not a PNG/);
});

test("a review whose proof is the change alone (`images=none`, any form of the request) shows its text and reads no folder", async () => {
  const w = world({ files: {}, comments: [requestComment(5, request("none"))] });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "review", JSON.stringify(seen));
  if (seen.kind !== "review") return;
  assert.deepEqual([seen.screens, seen.title, seen.prUrl], [[], "Saved cards", `https://github.com/${w.repository}/pull/12`]);
  assert.ok(w.calls.every(({ path }) => !path.includes("/contents/") && !path.includes("/git/blobs/")), JSON.stringify(w.calls));
});

test("the reference is the one of the review that covers the files the pull request changes, not the first review (#6074)", async () => {
  const shot = [{ name: "Ref", note: "n", before: null, after: "b1.png" }];
  const reviews = [{ paths: ["app/"], proof: "captures", judge: "chef", reference: "docs/first.png" }, { paths: ["audio/"], proof: "captures", judge: "chef", reference: "docs/second.png" }];
  const w = world({ files: files(reviewOf(shot)), pull: ["audio/voice.ts"], base: { ".brigade/kitchen.json": JSON.stringify({ reviews }), "docs/first.png": png(1), "docs/second.png": png(2) }, comments: [requestComment(5, request(await reviewHash({ source: SOURCE, screens: shot }, new Map([["b1.png", "b1"]]))))] });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "review", JSON.stringify(seen));
  if (seen.kind !== "review") return;
  assert.deepEqual(seen.screens[0]?.reference, { data: `data:image/png;base64,${png(2).toString("base64")}` });
});

const DIAGRAM = { before: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }], links: [] }, after: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }], links: [] }, question: { text: "Is it clear?", recommended: "Yes", why: "It reads what was saved.", others: ["No"] } };
const withDiagram = (text: string) => {
  const asked = requestComment(5, request(HASH_ECRAN));
  return { ...asked, body: `${asked.body}\n${diagramMarker(text)}` };
};
const readWith = async (text: string | null) => {
  const w = world({ files: files(reviewOf([{ name: "Écran 🍳", note: "n", before: null, after: "b1.png" }])), comments: [text === null ? requestComment(5, request(HASH_ECRAN)) : withDiagram(text)] });
  const seen = await readDesign({ repository: w.repository, ticket: TICKET, read: w.read });
  assert.ok("kind" in seen && seen.kind === "review", JSON.stringify(seen));
  return seen.kind === "review" ? seen : assert.fail();
};

test("the card reads the diagram and the question kept with the request; none kept, or one that is refused, falls back to the text with its reason (#6546)", async () => {
  assert.deepEqual((await readWith(JSON.stringify(DIAGRAM))).diagram, DIAGRAM);
  assert.equal((await readWith(null)).diagram, null);
  const seen = await readWith(JSON.stringify({ ...DIAGRAM, question: { ...DIAGRAM.question, others: [] } }));
  assert.ok(seen.diagram !== null && "invalid" in seen.diagram && /from 1 to 5 other answers/.test(seen.diagram.invalid));
  assert.doesNotMatch(seen.reasons, /review-diagram/);
  assert.match(seen.reasons, /^Parked for the chef/);
});
