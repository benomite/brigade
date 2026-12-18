import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { answerBody, parseReview, parseSketches, readAnswer, readRequest, readSettings, requestMarker, reviewHash, sketchesHash, type DesignAnswer, type DesignRequest } from "../../src/shared/design/review-file.ts";
import { settingsOfBase, watchSettings } from "../../src/design/settings-of-base.ts";
import { GitTimeout } from "../../src/worktree-git.ts";
import { projectHosts } from "../../src/bac-a-sable/kitchen-sandbox.ts";
import type { Regle } from "../../src/reseau.ts";
import { gitCli, type Git } from "../../src/kitchen/kitchen.ts";

const SHA = "a".repeat(40), HASH = "b".repeat(64), OTHER = "c".repeat(64);

test("readSettings: a missing file and an empty object are `auto`; an unknown design is `chef` with a warning", () => {
  const GITHUB = { ticketStore: "github", codeHost: "github" };
  assert.deepEqual(readSettings(null), { risk: [], release: "auto", design: "auto", screens: [], providers: GITHUB });
  assert.deepEqual(readSettings("{}"), { risk: [], release: "auto", design: "auto", screens: [], providers: GITHUB });
  assert.deepEqual(readSettings('{"design":"chef"}'), { risk: [], release: "auto", design: "chef", screens: [], providers: GITHUB });
  const unknown = readSettings('{"design":"CHEF"}');
  assert.ok("design" in unknown && unknown.design === "chef" && /design/.test(unknown.warning ?? ""));
  assert.deepEqual(readSettings('{"risk":["a/"],"release":"chef","design":"chef","screens":["app/"]}'), { risk: ["a/"], release: "chef", design: "chef", screens: ["app/"], providers: GITHUB });
});

test("readSettings: a project declares its ticket store and its code host; a name no adapter serves makes the settings unreadable", () => {
  assert.deepEqual(readSettings('{"ticketStore":"github","codeHost":"github"}'), { risk: [], release: "auto", design: "auto", screens: [], providers: { ticketStore: "github", codeHost: "github" } });
  assert.deepEqual(readSettings('{"ticketStore":"gitlab"}'), { risk: [], release: "auto", design: "auto", screens: [], providers: { ticketStore: "gitlab", codeHost: "github" } });
  assert.deepEqual(readSettings('{"ticketStore":"notion"}'), { unreadable: '.brigade/kitchen.json: "ticketStore" is "notion": Brigade serves "github", "gitlab"' });
  assert.deepEqual(readSettings('{"codeHost":"notion"}'), { unreadable: '.brigade/kitchen.json: "codeHost" is "notion": Brigade serves "github", "gitlab"' });
  assert.ok("unreadable" in readSettings('{"codeHost":7}'));
});

test("readSettings: invalid JSON, a non-object and a wrong type are unreadable", () => {
  for (const text of ["{", "[]", "null", '{"risk":"x"}', '{"screens":[1]}']) assert.ok("unreadable" in readSettings(text), text);
});

const shot = (extra = {}) => ({ name: "Card form", note: "Errors are under the fields.", before: "card-before.png", after: "card-after.png", ...extra });
const review = (extra = {}) => JSON.stringify({ source: SHA, screens: [shot(), { name: "Saved cards", note: "New screen.", before: null, after: "saved.png" }], ...extra });

test("parseReview accepts both examples of the spec", () => {
  const ok = parseReview(review());
  assert.ok("screens" in ok && ok.screens.length === 2 && ok.screens[1]?.before === null);
  const none = parseReview(JSON.stringify({ source: SHA, screens: [], reason: "Only a comment changed." }));
  assert.deepEqual(none, { source: SHA, screens: [], reason: "Only a comment changed." });
});

test("parseReview refuses what the limits forbid", () => {
  const bad = (text: string) => assert.ok("invalid" in parseReview(text), text);
  bad(review({ screens: [shot({ before: null, after: null })] }));
  bad(review({ screens: Array.from({ length: 13 }, () => shot()) }));
  bad(JSON.stringify({ source: SHA, screens: [] }));
  bad(JSON.stringify({ source: SHA, screens: [], reason: "  " }));
  bad(review({ screens: [shot({ name: "  " })] }));
  bad(review({ source: "abc123" }));
  for (const file of ["../a.png", "a/b.png", "a.svg", "..a.png", "a..b.png", ".hidden.png"]) bad(review({ screens: [shot({ after: file })] }));
  bad(review({ screens: [shot({ note: 3 })] }));
  bad(review({ screens: [shot({ after: 3 })] }));
  bad(review({ screens: "x" }));
  bad("{");
  bad("[]");
  assert.ok(!("invalid" in parseReview(review({ screens: Array.from({ length: 12 }, () => shot()) }))));
});

const sketch = (letter: string, extra = {}) => ({ letter, name: `Sketch ${letter}`, image: `${letter.toLowerCase()}.png`, reason: "Because.", recommended: letter === "A", ...extra });
const sketches = (list: unknown[], question = "Which layout?") => JSON.stringify({ question, sketches: list });

test("parseSketches accepts 2 or 3 sketches and refuses the rest", () => {
  assert.ok(!("invalid" in parseSketches(sketches([sketch("A"), sketch("B")]))));
  assert.ok(!("invalid" in parseSketches(sketches([sketch("A"), sketch("B"), sketch("C")]))));
  const bad = (text: string) => assert.ok("invalid" in parseSketches(text), text);
  bad(sketches([sketch("A")]));
  bad(sketches([sketch("A"), sketch("B"), sketch("C"), sketch("A")]));
  bad(sketches([sketch("A"), sketch("A")]));
  bad(sketches([sketch("B"), sketch("A")]));
  bad(sketches([sketch("A"), sketch("C")]));
  bad(sketches([sketch("A", { recommended: false }), sketch("B")]));
  bad(sketches([sketch("A"), sketch("B", { recommended: true })]));
  bad(sketches([sketch("A"), sketch("B", { image: "b.svg" })]));
  bad(sketches([sketch("A"), sketch("B")], " "));
  bad("{");
});

// The expected values were computed outside the code under test: sha256sum of the exact JSON.
test("reviewHash: fixed values, accents and emoji in both Unicode forms, equal names, order, and `source`", async () => {
  const blobs = new Map([["b0.png", "b0"], ["b1.png", "b1"], ["b2.png", "b2"]]);
  const one = (name: string, before: string | null, after: string | null) => ({ name, note: "n", before, after });
  const of = (screens: ReturnType<typeof one>[], source = SHA) => reviewHash({ source, screens }, blobs);
  const nfc = "Écran 🍳";
  assert.equal(await of([one(nfc, null, "b1.png")]), "605a85c28bed860f1748397a90025caa93ceb52903b94966ee99f35ff216c1f3");
  assert.equal(await of([one(nfc.normalize("NFD"), null, "b1.png")]), "f67ed59694ad4d1feb643cdbd503db4a4dc3a3c435b9a5cd79b0d2ea6901c94c");
  assert.equal(await of([one("Écran", "b0.png", "b1.png")]), "68a9ee3879e2141eb990847c664d7d5a9c4be171c7a8809965ab4db729e96078");
  assert.equal(await of([one("Same", null, "b1.png"), one("Same", null, "b2.png")]), "e3b1eeb201b901d03912f2e79deb5bcfc52271612cbc3db5985039573c0230f7");
  assert.equal(await of([one("Same", null, "b2.png"), one("Same", null, "b1.png")]), "bce351e1334cee70017e7b536a3060729924ac86a68f6e806c3de9a8308f1d33");
  assert.equal(await of([one("Same", null, "b1.png")], "d".repeat(40)), await of([one("Same", null, "b1.png")]));
  await assert.rejects(of([one("X", null, "missing.png")]), /missing\.png/);
  await assert.rejects(of([one("X", "missing.png", "b1.png")]), /missing\.png/);
});

test("sketchesHash: a fixed value, and a missing blob throws", async () => {
  const blobs = new Map([["a.png", "b1"], ["b.png", "b2"]]);
  const value = { question: "Which?", sketches: [{ letter: "A" as const, name: "One", image: "a.png", reason: "r", recommended: true }, { letter: "B" as const, name: "Two", image: "b.png", reason: "r2", recommended: false }] };
  assert.equal(await sketchesHash(value, blobs), "7050c806397bedd867b6929edf284bb9430c3dc1fdb7dfd66c490fba0f1111c0");
  await assert.rejects(sketchesHash(value, new Map([["a.png", "b1"]])), /b\.png/);
});

const requests: DesignRequest[] = [{ kind: "review", pr: 12, head: SHA, images: HASH, change: "none" }, { kind: "review", pr: 7, head: SHA, images: HASH, change: "deadbeef" }, { kind: "sketches", head: SHA, images: HASH }];
const answers: DesignAnswer[] = [
  { decision: "approve", pr: 12, images: HASH, change: "none", text: "" },
  { decision: "approve", pr: 12, images: HASH, change: "none", text: "Nice." },
  { decision: "send-back", pr: 12, images: HASH, change: "deadbeef", text: "Make the title bigger.\n\nAnd the button." },
  { decision: "choose", choice: "B", images: HASH, text: "" },
  { decision: "choose", choice: "C", images: HASH, text: "This one." },
  { decision: "others", images: HASH, text: "Try something calmer." },
];

test("each marker survives a round trip, with the exact format of the spec", () => {
  assert.equal(requestMarker(requests[0] as DesignRequest), `<!-- brigade:design-review pr=12 head=${SHA} images=${HASH} change=none -->`);
  assert.equal(requestMarker(requests[2] as DesignRequest), `<!-- brigade:design-sketches head=${SHA} images=${HASH} -->`);
  assert.equal(answerBody(answers[2] as DesignAnswer).split("\n")[0], `<!-- brigade:design-answer pr=12 images=${HASH} change=deadbeef decision=send-back -->`);
  assert.equal(answerBody(answers[3] as DesignAnswer).split("\n")[0], `<!-- brigade:design-answer images=${HASH} decision=choose choice=B -->`);
  assert.equal(answerBody(answers[5] as DesignAnswer).split("\n")[0], `<!-- brigade:design-answer images=${HASH} decision=others -->`);
  for (const request of requests) assert.deepEqual(readRequest(`The kitchen says things.\n\n${requestMarker(request)}`), request);
  for (const answer of answers) assert.deepEqual(readAnswer(answerBody(answer)), answer);
});

test("readAnswer refuses a marker that is not first, unknown or incomplete, quoted or in a code block; send-back and others need text", () => {
  const marker = (answerBody(answers[1] as DesignAnswer).split("\n")[0]) as string;
  assert.equal(readAnswer(`Hello\n${marker}\nNice.`), null);
  assert.equal(readAnswer(` ${marker}\nNice.`), null);
  assert.equal(readAnswer(`> ${marker}\nNice.`), null);
  assert.equal(readAnswer(`\`\`\`\n${marker}\n\`\`\``), null);
  assert.equal(readAnswer(marker.replace("decision=approve", "decision=merge")), null);
  assert.equal(readAnswer(marker.replace(` pr=12`, "")), null);
  assert.equal(readAnswer(marker.replace(` images=${HASH}`, "")), null);
  assert.equal(readAnswer(marker.replace(`change=none`, "change=")), null);
  assert.equal(readAnswer(`<!-- brigade:design-answer images=${HASH} decision=choose choice=D -->\n`), null);
  assert.equal(readAnswer(`<!-- brigade:design-answer images=${HASH} decision=choose -->\n`), null);
  assert.equal(readAnswer(marker.replace("approve", "send-back")), null);
  assert.equal(readAnswer(`${marker.replace("approve", "send-back")}\n  \n`), null);
  assert.equal(readAnswer(`<!-- brigade:design-answer images=${HASH} decision=others -->`), null);
  assert.ok(readAnswer(`${marker}\nNice.`));
  assert.ok(readAnswer(marker));
});

test("readRequest needs its marker alone on its line, outside any quote or code block", () => {
  const marker = requestMarker(requests[0] as DesignRequest);
  assert.equal(readRequest(`> ${marker}`), null);
  assert.equal(readRequest(`text ${marker}`), null);
  assert.equal(readRequest(`${marker} text`), null);
  assert.equal(readRequest(`\`\`\`\n${marker}\n\`\`\``), null);
  assert.equal(readRequest(`~~~md\n${marker}\n~~~`), null);
  assert.equal(readRequest(`    ${marker}`), null);
  assert.equal(readRequest(`${marker.replace("pr=12", "pr=x")}`), null);
  assert.equal(readRequest(`${marker.replace("head=" + SHA, "head=abc")}`), null);
  assert.deepEqual(readRequest(`\`\`\`\nx\n\`\`\`\n\n${marker}\r\n`), requests[0]);
  // An agent's marker made inert earlier in the comment never wins over the kitchen's, which comes last.
  assert.deepEqual(readRequest(`> ${requestMarker({ ...(requests[0] as DesignRequest), images: OTHER } as DesignRequest)}\n\n${marker}`), requests[0]);
});

test("review-file.ts has no `node:` import: the app imports it", () => {
  const text = readFileSync(join(import.meta.dirname, "../../src/shared/design/review-file.ts"), "utf8");
  assert.doesNotMatch(text, /\bfrom\s+["']node:|\bimport\s*\(?\s*["']node:|\brequire\s*\(/);
  assert.doesNotMatch(text, /^import .* from "(?![.]{1,2}\/)/m);
});

function repoWith(file: string | null) {
  const root = mkdtempSync(join(tmpdir(), "settings-"));
  const sh = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, "-c", "user.email=s@s", "-c", "user.name=s", ...args], { stdio: "pipe" }).toString();
  const bare = join(root, "o.git"), seed = join(root, "seed"), clone = join(root, "clone");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  execFileSync("git", ["clone", "-q", bare, seed], { stdio: "pipe" });
  writeFileSync(join(seed, "README"), "hi");
  sh(seed, "add", "README");
  if (file !== null) {
    execFileSync("mkdir", ["-p", join(seed, ".brigade")]);
    writeFileSync(join(seed, ".brigade/kitchen.json"), file);
    sh(seed, "add", ".brigade/kitchen.json");
  }
  sh(seed, "commit", "-qm", "seed");
  sh(seed, "push", "-q", "origin", "HEAD:main");
  execFileSync("git", ["clone", "-q", bare, clone], { stdio: "pipe" });
  return { clone, bare };
}

test("settingsOfBase tells a file missing from the base (default) from a Git command that fails (unreadable)", async () => {
  const git: Git = (cwd, args, input) => gitCli(process.env, cwd)(cwd, args, input);
  const missing = repoWith(null);
  assert.deepEqual(await settingsOfBase(git, missing.clone, "main"), { risk: [], release: "auto", design: "auto", screens: [], providers: { ticketStore: "github", codeHost: "github" } });
  const present = repoWith('{"design":"chef","screens":["app/"]}');
  assert.deepEqual(await settingsOfBase(git, present.clone, "main"), { risk: [], release: "auto", design: "chef", screens: ["app/"], providers: { ticketStore: "github", codeHost: "github" } });
  assert.ok("unreadable" in (await settingsOfBase(git, present.clone, "no-such-branch")));
  assert.ok("unreadable" in (await settingsOfBase(git, join(present.clone, "nowhere"), "main")));
  assert.ok("unreadable" in (await settingsOfBase(git, repoWith("{").clone, "main")));
});

test("watchSettings logs a problem once, not at every turn, and again when it changes", async () => {
  const lines: string[] = [];
  const { clone } = repoWith("{");
  const watched = watchSettings(gitCli(process.env, clone), clone, "main", (line) => lines.push(line));
  assert.equal(watched.settings(), null);
  for (let i = 0; i < 3; i++) await watched.read();
  assert.equal(watched.settings(), null);
  assert.equal(lines.length, 1);
  assert.match(lines[0] as string, /nothing merges until it is fixed/);
  const maybe = repoWith('{"design":"maybe"}').clone;
  const warned = watchSettings(gitCli(process.env, maybe), maybe, "main", (line) => lines.push(line));
  await warned.read();
  await warned.read();
  assert.equal(warned.settings()?.design, "chef");
  assert.equal(lines.length, 2);
});

test("a read of the base stopped at its time limit is told and keeps the settings and the allowed hosts: the turn goes on (#6030)", async () => {
  const { clone } = repoWith('{"design":"chef","screens":["app/"]}');
  const real = gitCli(process.env, clone);
  let stalled = false;
  const git: Git = (cwd, args, input) => (stalled ? Promise.reject(new GitTimeout(`git ${args.join(" ")}: stopped after 120 s, its time limit`)) : real(cwd, args, input));
  const lines: string[] = [];
  const watched = watchSettings(git, clone, "main", (line) => lines.push(line));
  await watched.read();
  stalled = true;
  await watched.read();
  assert.equal(watched.settings()?.design, "chef");
  assert.ok(lines.some((line) => /in time: the settings stay/.test(line)), lines.join("\n"));
  const kept = [{ host: "kept.example" }] as unknown as Regle[];
  assert.equal(await projectHosts(git, clone, "main", undefined, kept), kept);
  await assert.rejects(projectHosts(git, clone, "main"), GitTimeout);
});
