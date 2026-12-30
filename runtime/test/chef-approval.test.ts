// The chef's approval (#4878): only the chef's own answer approves, only for the change shown, and the rules live in
// one file of their own, a risk zone.
import { reviewsOfOldKeys } from "../src/shared/design/review-file.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { answerOf, changeOf, inert, mergeOrAsk, onChefAnswer, type AskingKitchen, type ChefKitchen } from "../src/design/chef-approval.ts";
import { OPENING, requestBody, reviewState, standingReview, type Said } from "../src/shared/design/decisions.ts";
import { NO_IMAGES, requestMarker as marker } from "../src/shared/design/review-file.ts";
import { readDiagram } from "../src/shared/design/diagram.ts";
import { readGeneratedFiles } from "../src/shared/generated-files.ts";
import { gitCli } from "../src/kitchen/kitchen.ts";
import { ENV_GIT } from "./outils.ts";

const CHANGE = "a777c7bb1475c354ebcdda84578a79d6c0b23118";
const HEAD = "0123456789abcdef0123456789abcdef01234567";
// The request as the kitchen posts it now: one marker, the judge in it; `old` is the form posted before it (the risk zone's merge request).
const request = (pr: number, change: string | null = CHANGE, judge = "chef") => `${OPENING}${pr}, but it touches a risk zone (runtime/src/kitchen/main.ts): it waits for ${judge === "chef" ? "the chef" : judge}.${change === null ? "" : `\n\n${marker({ kind: "review", judge, pr, head: HEAD.padEnd(40, "0"), images: NO_IMAGES, change })}`}`;
const old = (pr: number, change: string | null = CHANGE) => `${OPENING}${pr}, but it touches a risk zone (runtime/src/kitchen/main.ts): it waits for the chef to merge it.${change === null ? "" : `\n\n<!-- brigade:merge-request pr=${pr} change=${change} head=${HEAD} -->`}`;
const state = (comments: readonly Said[], pr: number, change: string) => reviewState(comments, { pr, images: NO_IMAGES, change }).kind;
const app = (gesture: string, text: string) => `<!-- brigade:reponse gesture=${gesture} -->\n${text}`;

test("an approval is `merge` alone, in any case, with or without a final full stop, or an answer marked gesture=merge; any other text is a request (#4878, 1)", () => {
  for (const body of ["merge", "Merge.", "MERGE", "  merge\n", app("resume", "merge"), app("resume", "Merge."), app("merge", "Merge PR #100"), app("merge", "")]) assert.equal(answerOf(body).approves, true, body);
  for (const body of ["merge it, but rename the button", "Merge PR #100", "merge!", "merge merge", "no merge", "ok", app("resume", "merge, then rename it"), app("resume", "Merge PR #100"), "ok\n<!-- brigade:reponse gesture=merge -->", " <!-- brigade:reponse gesture=merge -->\nok"]) assert.equal(answerOf(body).approves, false, body);
  assert.equal(answerOf(app("resume", "Rename the button")).text, "Rename the button");
});

test("an answer counts only for the latest request posted before it, only for the PR it names; its judge's latest answer wins (#4878, 2)", () => {
  for (const form of [request, old]) {
    assert.equal(state([form(100), "merge"], 100, CHANGE), "approved");
    assert.equal(state([form(100), "merge"], 101, CHANGE), "ask", "another pull request");
    assert.equal(state(["merge", form(100)], 100, CHANGE), "wait", "an answer before the request");
    assert.equal(state([form(100), "merge", form(100)], 100, CHANGE), "wait", "an answer to an earlier request");
    assert.equal(state([form(100), "merge", "rename the button first"], 100, CHANGE), "send-back", "a later request cancels the approval");
    assert.equal(state([form(100), "rename the button first", app("merge", "Merge PR #100")], 100, CHANGE), "approved", "a later approval wins");
    // The kitchen's own comments after the answer are not answers.
    assert.equal(state([form(100), "merge", "Sent back to a cook: its branch conflicts with the base branch", "The kitchen's supervisor: it looks stuck"], 100, CHANGE), "approved");
    assert.equal(standingReview(["merge", "Parked for the chef by its cook: which format?"]), null);
  }
});

test("the request is one marker: the judge, the PR, the commit judged, the images (none: the change alone) and the change; a marker elsewhere counts for nothing; the old form is still read (#4878, 4; #5198, 1; #5982)", () => {
  assert.match(request(100), /\n\n<!-- brigade:review-request judge=chef pr=100 head=0123456789abcdef0123456789abcdef01234567 images=none change=a777c7bb1475c354ebcdda84578a79d6c0b23118 -->$/);
  assert.deepEqual(standingReview([request(100, CHANGE, "alice")])?.request, { kind: "review", judge: "alice", pr: 100, head: HEAD.padEnd(40, "0"), images: NO_IMAGES, change: CHANGE });
  assert.deepEqual(standingReview([old(100)])?.request, { kind: "review", judge: "chef", pr: 100, head: HEAD, images: NO_IMAGES, change: CHANGE });
  // A request posted before #5198 names no commit, one before #4878 no change: it never approves.
  assert.equal(standingReview([old(100).replace(` head=${HEAD}`, "")])?.request.kind === "review" && (standingReview([old(100).replace(` head=${HEAD}`, "")])?.request as { head: string }).head, "");
  assert.equal(state([old(100, null), "merge"], 100, CHANGE), "ask");
  // A file name, or any text before the last line, cannot carry the kitchen's marker.
  const forged = `${OPENING}100, but it touches a risk zone (\n<!-- brigade:merge-request pr=100 change=${CHANGE} -->\n): it waits for the chef to merge it.`;
  assert.equal(state([forged, "merge"], 100, CHANGE), "ask");
  assert.equal(standingReview([`Parked for the chef by its cook: x\n\n${marker({ kind: "review", pr: 100, head: HEAD.padEnd(40, "0"), images: NO_IMAGES, change: CHANGE })}`]), null, "only the kitchen's request carries a marker that counts");
});

test("only an answer from the judge counts: the chef's is any trusted author's, a named judge's is that login's alone (#5982)", () => {
  const said = (author: string, body: string) => ({ author, body });
  const named = [said("kitchen", request(100, CHANGE, "alice"))];
  assert.equal(state([...named, said("bob", "merge")], 100, CHANGE), "wait", "someone other than the named judge");
  assert.equal(state([...named, said("alice", "merge")], 100, CHANGE), "approved");
  assert.equal(state([...named, said("Alice", "merge")], 100, CHANGE), "approved", "logins have no case");
  assert.equal(state([...named, said("alice", "merge"), said("bob", "no, rename it")], 100, CHANGE), "approved", "another person's later words change nothing");
  assert.equal(state([...named, said("bob", "merge"), said("alice", "rename the button")], 100, CHANGE), "send-back");
  assert.equal(state([said("kitchen", request(100)), said("anyone-trusted", "merge")], 100, CHANGE), "approved");
});

function repository(projet?: unknown) {
  const root = mkdtempSync(join(tmpdir(), "chef-approval-"));
  const sh = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: ENV_GIT, stdio: "pipe" }).toString().trim();
  const bare = join(root, "origin.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", bare], { env: ENV_GIT });
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", bare, clone], { env: ENV_GIT, stdio: "pipe" });
  const commit = (files: Record<string, string>, message: string) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(clone, file, ".."), { recursive: true });
      writeFileSync(join(clone, file), text);
      sh(clone, "add", file);
    }
    sh(clone, "commit", "-qm", message);
    return sh(clone, "rev-parse", "HEAD");
  };
  commit({ "README": "hi", "risk/a.ts": "a\n", ...(projet === undefined ? {} : { ".claude/brigade/projet.json": JSON.stringify(projet) }) }, "seed");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  return { clone, sh, commit, git: gitCli(ENV_GIT, clone) };
}

test("the change is the fingerprint of the PR's own diff on its risk zones, or of the whole PR: a clean update from the base keeps it, a change or an added risk file changes it (#4878, 4, 5)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const first = commit({ "risk/a.ts": "a\nb\n", "docs.md": "one" }, "work");
  const zones = ["risk/"];
  const asked = await changeOf(git, clone, "main", first, zones);
  assert.deepEqual(asked.risky, ["risk/a.ts"]);
  assert.match(asked.change, /^[0-9a-f]{40}$/);
  // `git patch-id --verbatim` of the risk files' diff from the merge base, computed apart.
  const diff = execFileSync("git", ["diff", "-U0", "--binary", "--no-renames", "origin/main", first, "--", "risk/a.ts"], { cwd: clone, env: ENV_GIT });
  assert.equal(asked.change, execFileSync("git", ["patch-id", "--verbatim"], { cwd: clone, env: ENV_GIT, input: diff }).toString().split(" ")[0]);
  // A file outside the zones changes the whole PR's fingerprint, not the zones'.
  const docs = commit({ "docs.md": "two" }, "docs");
  assert.equal((await changeOf(git, clone, "main", docs, zones)).change, asked.change);
  assert.notEqual((await changeOf(git, clone, "main", docs, null)).change, (await changeOf(git, clone, "main", first, null)).change);
  // The base moves and is merged in cleanly: the PR's own diff is the same.
  sh(clone, "checkout", "-q", "main");
  commit({ "NEWS": "main moved" }, "main moves");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "work");
  sh(clone, "merge", "-q", "--no-edit", "origin/main");
  assert.equal((await changeOf(git, clone, "main", sh(clone, "rev-parse", "HEAD"), zones)).change, asked.change);
  // A change to a risk file, or a file added to a risk zone, is another change.
  const changed = commit({ "risk/a.ts": "a\nc\n" }, "change");
  assert.notEqual((await changeOf(git, clone, "main", changed, zones)).change, asked.change);
  sh(clone, "reset", "-q", "--hard", "HEAD~1");
  const added = commit({ "risk/new.ts": "x" }, "add");
  assert.deepEqual((await changeOf(git, clone, "main", added, zones)).risky, ["risk/a.ts", "risk/new.ts"]);
  assert.notEqual((await changeOf(git, clone, "main", added, zones)).change, asked.change);
  // A risk file moved out of its zone still counts: renames are not followed.
  sh(clone, "reset", "-q", "--hard", "HEAD~1");
  sh(clone, "mv", "risk/a.ts", "moved.ts");
  sh(clone, "commit", "-qm", "move");
  assert.deepEqual((await changeOf(git, clone, "main", sh(clone, "rev-parse", "HEAD"), zones)).risky, ["risk/a.ts"]);
});

test("the change ignores generated files and the lines the base moved around it, and says which files changed since (#6120, 1, 2)", async () => {
  const { clone, sh, commit, git } = repository({ generatedFiles: ["**/*.uid"] });
  sh(clone, "checkout", "-q", "-b", "work");
  const first = commit({ "risk/a.ts": "a\nb\n", "scene.tscn": "x" }, "work");
  const asked = await changeOf(git, clone, "main", first, null);
  // A file the project declares generated is no part of the change.
  const generated = commit({ "scene.tscn.uid": "uid://abc\n" }, "work left uncommitted by the cook");
  assert.equal((await changeOf(git, clone, "main", generated, null)).change, asked.change);
  assert.deepEqual((await changeOf(git, clone, "main", generated, null)).files, ["risk/a.ts", "scene.tscn"]);
  // The base adds a line right next to the branch's own, and is merged in: the change is the same.
  sh(clone, "checkout", "-q", "main");
  commit({ "risk/a.ts": "main line\na\n" }, "main edits the registry");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "work");
  sh(clone, "merge", "-q", "--no-edit", "origin/main");
  assert.equal((await changeOf(git, clone, "main", sh(clone, "rev-parse", "HEAD"), null)).change, asked.change);
  // A change to the delivery's own content differs, and is named since the version before.
  const changed = commit({ "scene.tscn": "y" }, "own change");
  assert.notEqual((await changeOf(git, clone, "main", changed, null)).change, asked.change);
  assert.match(requestBody({ kind: "review", pr: 1, head: changed, images: NO_IMAGES, change: "c", judge: "chef" }, { screens: 0, risky: ["risk/a.ts"], release: false, since: ["scene.tscn"] }), /Changed since the version last shown: scene\.tscn\./);
});

test("the same print is not the same change when a line moved or another identical one went: the approved head merged with the base must give the new tree (#6120, 2)", async () => {
  const { clone, sh, commit, git } = repository();
  commit({ "risk/b.ts": "d\nm\nd\np\nq\n" }, "base file");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "-b", "work");
  const first = commit({ "risk/b.ts": "m\nd\np\nN\nq\n" }, "work");
  const prior = { head: first, change: (await changeOf(git, clone, "main", first, null)).change };
  // The base moves on and is merged in: the same change, whatever the print.
  sh(clone, "checkout", "-q", "main");
  commit({ "other.txt": "o" }, "main moves");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "work");
  sh(clone, "merge", "-q", "--no-edit", "origin/main");
  const merged = sh(clone, "rev-parse", "HEAD");
  assert.equal((await changeOf(git, clone, "main", merged, null, prior)).change, prior.change);
  // The added line sits one line higher, the other of the two `d` is the one removed: the print is the same, the change is not.
  const other = commit({ "risk/b.ts": "d\nm\np\nN\nq\n" }, "own change");
  assert.equal((await changeOf(git, clone, "main", other, null)).change, prior.change, "the print alone cannot tell");
  assert.notEqual((await changeOf(git, clone, "main", other, null, prior)).change, prior.change);
  const higher = commit({ "risk/b.ts": "m\nd\nN\np\nq\n" }, "line moved");
  assert.equal((await changeOf(git, clone, "main", higher, null)).change, prior.change, "the print alone cannot tell");
  assert.notEqual((await changeOf(git, clone, "main", higher, null, prior)).change, prior.change);
});

test("a file of the approved change put back to the base asks again, though the print of the rest is the same (#6120, 2)", async () => {
  const { clone, sh, commit, git } = repository();
  commit({ "risk/a.ts": "a0", "risk/b.ts": "b0" }, "base files");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "-b", "work");
  const first = commit({ "risk/a.ts": "a1", "risk/b.ts": "b1" }, "work");
  const prior = { head: first, change: (await changeOf(git, clone, "main", first, ["risk/"])).change };
  const head = commit({ "risk/b.ts": "b0" }, "b put back to the base");
  assert.notEqual((await changeOf(git, clone, "main", head, ["risk/"], prior)).change, prior.change);
  assert.equal((await changeOf(git, clone, "main", first, ["risk/"], prior)).change, prior.change);
});

test("a refusal by the pass cancels earlier approvals, the last one before parking for the supervisor included; a red CI or a conflict does not (#4878, 6)", () => {
  for (const refusal of [
    "Sent back to a cook (try 1/3): refused by the pass: the export is missing",
    "Parked for the supervisor: refused 3 times. Last reason: refused by the pass: the export is missing",
    "The kitchen: refused by the pass: the export is missing. Child #12 is opened for it.",
  ]) assert.equal(standingReview([request(100), "merge", refusal]), null, refusal);
  assert.equal(standingReview([request(100), "Sent back to a cook (try 1/3): refused by the pass: x", "merge"]), null, "an answer after a refusal waits for the next request");
  for (const kept of [
    "Sent back to a cook (try 1/3): the CI is red: tests",
    "Sent back to a cook: its branch conflicts with the base branch",
    "Parked for the supervisor: refused 3 times. Last reason: the CI is red: tests",
    "The kitchen: its branch conflicts with main. Child #12 is opened for it.",
    "The kitchen: the CI is red: tests. Child #12 is opened for it.",
  ]) assert.equal(state([request(100), "merge", kept], 100, CHANGE), "approved", kept);
});

test("a request with no fingerprint, posted before #4878, never approves: the chef is asked once more (#4878, 7)", async () => {
  assert.equal(state([old(100, null), "merge"], 100, CHANGE), "ask");
  // The pass approves again: a new request, with its fingerprint, is posted; no merge.
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const head = commit({ "risk/a.ts": "changed" }, "work");
  const comments: Array<string | { author?: string; body: string }> = [old(100, null), "merge"].map((body) => ({ body }));
  const merged: string[] = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string, tail = "") => (comments.push({ body: `${body}${tail}` }), ""), labels: async () => {}, open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, comments: async () => comments as Array<{ body: string }>, merge: async (_one, _pr, at) => void merged.push(at), log: () => {}, refuse: async () => {},
  };
  const issue = { number: 1, title: "t", labels: ["in-pass"], trusted: true, dependsOn: [] };
  await mergeOrAsk(kitchen, issue, 100, head);
  assert.deepEqual(merged, []);
  assert.equal(comments.length, 3);
  assert.equal((standingReview(comments.map((one) => (one as { body: string }).body))?.request as { change: string }).change, (await changeOf(git, clone, "main", head, ["risk/"])).change);
  // Approved for that change, it is merged on that very head.
  comments.push({ body: "merge" });
  await mergeOrAsk(kitchen, issue, 100, head);
  assert.deepEqual(merged, [head]);
});

test("the request to the judge carries the pass's diagram and question, kept as a marker the app reads; none when the pass wrote none (#6546)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const head = commit({ "risk/a.ts": "changed" }, "work");
  const comments: Array<{ body: string }> = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string, tail = "") => (comments.push({ body: `${body}${tail}` }), ""), labels: async () => {}, open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, comments: async () => comments, merge: async () => {}, log: () => {}, refuse: async () => {},
  };
  const issue = { number: 1, title: "t", labels: ["in-pass"], trusted: true, dependsOn: [] };
  const diagram = { before: { parts: [{ id: "a", name: "A", files: ["risk/a.ts"], change: "changed" }], links: [] }, after: { parts: [{ id: "a", name: "A", files: ["risk/a.ts"], change: "changed" }], links: [] }, question: { text: "Fine?", recommended: "Yes", why: "It does what the ticket asks.", others: ["No"] } };
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n" + JSON.stringify(diagram) + "\n```");
  assert.deepEqual(readDiagram(comments[0]?.body as string), diagram);
  assert.equal(standingReview(comments.map((one) => one.body))?.request.kind, "review");
  comments.length = 0;
  await mergeOrAsk(kitchen, issue, 100, head);
  assert.equal(readDiagram(comments[0]?.body as string), null);
});

test("a diagram that is not the delivery's change never counts against the cook's delivery: the review reaches the chef without it, and a matching one reaches the judge (#6547, #6638)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const head = commit({ "risk/a.ts": "changed", "other/b.rs": "changed" }, "work");
  const comments: Array<{ body: string }> = [];
  const moves: string[] = [], refusals: string[] = [], logs: string[] = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string, tail = "") => (comments.push({ body: `${body}${tail}` }), ""), labels: async (_n: number, add: string[]) => void moves.push(...add), open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, comments: async () => comments, merge: async () => {}, log: (line: string) => void logs.push(line), refuse: async (reason) => void refusals.push(reason),
  };
  const issue = { number: 1, title: "t", labels: ["in-pass"], trusted: true, dependsOn: [] };
  const drawn = (...files: string[]) => JSON.stringify({ before: { parts: [{ id: "a", name: "Reader", files, change: "changed" }], links: [] }, after: { parts: [{ id: "a", name: "Reader", files, change: "changed" }], links: [] }, question: { text: "Fine?", recommended: "Yes", why: "It does what the ticket asks.", others: ["No"] } });
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n" + drawn("risk/a.ts", "other/b.rs") + "\n```");
  assert.deepEqual(moves, ["parked:chef", "approved"]);
  assert.equal(standingReview(comments.map((one) => one.body))?.request.kind, "review");
  comments.length = 0;
  moves.length = 0;
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n" + drawn("risk/a.ts", "other/b.rs", "docs/ghost.md") + "\n```");
  assert.deepEqual(moves, ["parked:chef", "approved"]);
  assert.equal(readDiagram(comments[0]?.body as string), null);
  assert.match(logs.splice(0)[0] as string, /parts naming a file the delivery does not change: Reader/);
  comments.length = 0;
  const named = JSON.parse(drawn("risk/a.ts", "other/b.rs"));
  named.before.parts[0].name = named.after.parts[0].name = "a.ts";
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n" + JSON.stringify(named) + "\n```");
  assert.equal(readDiagram(comments[0]?.body as string), null);
  assert.match(logs.splice(0)[0] as string, /left out of the review.*parts named by a file: a\.ts/);
  comments.length = 0;
  moves.length = 0;
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n{\n```\nlater:\n```diagram\n" + drawn("risk/a.ts", "other/b.rs") + "\n```\nVERDICT: merge");
  assert.deepEqual(moves, ["parked:chef", "approved"]);
  comments.length = 0;
  moves.length = 0;
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "VERDICT: merge");
  assert.deepEqual(moves, ["parked:chef", "approved"]);
  comments.length = 0;
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n" + drawn("risk/a.ts") + "\n```");
  assert.match(logs.splice(0)[0] as string, /no changed part covers: other\/b\.rs/);
  comments.length = 0;
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n{\n```");
  assert.match(logs[0] as string, /not valid JSON/);
  comments.length = 0;
  moves.length = 0;
  const noFiles = JSON.parse(drawn("risk/a.ts", "other/b.rs"));
  delete noFiles.before.parts[0].files;
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n" + JSON.stringify(noFiles) + "\n```\nVERDICT: merge");
  assert.deepEqual(moves, ["parked:chef", "approved"]);
  assert.equal(readDiagram(comments[0]?.body as string), null);
  assert.deepEqual(refusals, []);
});

test("a delivery with no risk zone is merged even when the pass's diagram does not cover its files (#6600)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const head = commit({ "other/b.rs": "changed" }, "work");
  const merged: string[] = [], refusals: string[] = [];
  const kitchen: AskingKitchen = {
    act: { comment: async () => "", labels: async () => {}, open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, comments: async () => [], merge: async (_one, _pr, at) => void merged.push(at), log: () => {}, refuse: async (reason) => void refusals.push(reason),
  };
  const issue = { number: 1, title: "t", labels: ["in-pass"], trusted: true, dependsOn: [] };
  const part = { id: "a", name: "Reader", files: ["docs/ghost.md"], change: "changed" };
  const drawn = JSON.stringify({ before: { parts: [part], links: [] }, after: { parts: [part], links: [] }, question: { text: "Fine?", recommended: "Yes", why: "It does what the ticket asks.", others: ["No"] } });
  await mergeOrAsk(kitchen, issue, 100, head, undefined, "```diagram\n" + drawn + "\n```");
  assert.deepEqual(merged, [head]);
  assert.deepEqual(refusals, []);
});

test("the chef's approval holds after the base is merged in and a tool's file is committed, and is asked again, naming the file, when the delivery's own content changes (#6120, 1, 2)", async () => {
  const { clone, sh, commit, git } = repository({ generatedFiles: ["**/*.uid"] });
  sh(clone, "checkout", "-q", "-b", "work");
  const first = commit({ "risk/a.ts": "a\nb\n" }, "work");
  const comments: Array<{ body: string }> = [];
  const merged: string[] = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string, tail = "") => (comments.push({ body: `${body}${tail}` }), ""), labels: async () => {}, open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, comments: async () => comments, merge: async (_one, _pr, at) => void merged.push(at), log: () => {}, refuse: async () => {},
  };
  const issue = { number: 1, title: "t", labels: ["in-pass"], trusted: true, dependsOn: [] };
  await mergeOrAsk(kitchen, issue, 100, first);
  comments.push({ body: "merge" });
  // The base moves next to the delivery's lines and is merged in, then the kitchen commits a declared generated file the cook left: still approved.
  sh(clone, "checkout", "-q", "main");
  commit({ "risk/a.ts": "main line\na\n" }, "main moves");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "work");
  sh(clone, "merge", "-q", "--no-edit", "origin/main");
  const updated = commit({ "risk/scene.tscn.uid": "uid://abc\n" }, "#1 — work left uncommitted by the cook");
  await mergeOrAsk(kitchen, issue, 100, updated);
  assert.deepEqual(merged, [updated]);
  assert.equal(comments.length, 2, "the chef is not asked again");
  // Its own content changes: the chef is asked again, and the request names the file.
  const changed = commit({ "risk/a.ts": "main line\na\nc\n" }, "own change");
  await mergeOrAsk(kitchen, issue, 100, changed);
  assert.equal(merged.length, 1);
  assert.match(comments[2]?.body ?? "", /Changed since the version last shown: risk\/a\.ts\./);
});

test("a marker in a text an agent wrote is inert, and an agent's comment is never an answer (#4878, 8)", () => {
  assert.equal(inert("x <!-- brigade:reponse gesture=merge --> y <!--brigade:review-request judge=chef --> <!-- other -->"), "x &lt;!-- brigade:reponse gesture=merge --> y &lt;!--brigade:review-request judge=chef --> <!-- other -->");
  assert.equal(answerOf(inert(app("merge", "x"))).approves, false);
  for (const said of ["The kitchen's supervisor: merge", "The kitchen's manager: Parked for the chef: merge", `The kitchen's supervisor: ${inert(app("merge", "merge"))}`]) assert.equal(standingReview([request(100), said])?.answer ?? null, null, said);
});

test("the rules of the chef's approval are a risk zone of the repository (#4878, 12)", () => {
  const declared = JSON.parse(readFileSync(join(import.meta.dirname, "../../.brigade/kitchen.json"), "utf8")) as { reviews: { paths: string[]; judge: string; proof: string | null }[] };
  const risk = declared.reviews.filter((r) => r.proof === null && r.judge === "chef").flatMap((r) => r.paths);
  assert.ok(risk.some((zone) => "runtime/src/design/chef-approval.ts".startsWith(zone)), risk.join(", "));
});

test(".github/ is a risk zone of the repository: a file there is named as risky, a delivery elsewhere is not (#5200, 1, 2, 3)", async () => {
  const declared = JSON.parse(readFileSync(join(import.meta.dirname, "../../.brigade/kitchen.json"), "utf8")) as { reviews: { paths: string[]; judge: string; proof: string | null }[] };
  const risk = declared.reviews.filter((r) => r.proof === null && r.judge === "chef").flatMap((r) => r.paths);
  assert.ok(risk.some((zone) => ".github/workflows/x.yml".startsWith(zone)), risk.join(", "));
  assert.ok(!risk.some((zone) => "docs/x.md".startsWith(zone)));
  assert.match(readFileSync(join(import.meta.dirname, "../../docs/runtime/README.md"), "utf8"), /`\.github\/`/);
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "gh");
  const head = commit({ ".github/workflows/w.yml": "on: push", "docs/a.md": "a" }, "gh");
  assert.deepEqual((await changeOf(git, clone, "main", head, risk)).risky, [".github/workflows/w.yml"]);
  sh(clone, "checkout", "-q", "-b", "plain", "main");
  const plain = commit({ "docs/b.md": "b" }, "plain");
  assert.deepEqual((await changeOf(git, clone, "main", plain, risk)).risky, []);
});

// A delivery whose proof the pass has not made is judged with an unseen proof (#6133): never merged unseen, never held in `in-pass` for ever.
test("while the design review is on, a lone ticket with no proof goes from the pass to the chef, not merged and not sent round the pass again (#5123, #6133)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const head = commit({ "risk/a.ts": "changed", "app/vue/card.txt": "screen" }, "work");
  sh(clone, "push", "-q", "origin", "work");
  const merged: string[] = [];
  const labels: string[][] = [];
  const posted: string[] = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string) => (posted.push(body), ""), labels: async (_n: number, add: string[] = [], remove: string[] = []) => void labels.push([add.join(), remove.join()]), open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, design: { reviews: reviewsOfOldKeys({ risk: ["risk/"], design: "chef", screens: ["app/vue/"] }) },
    comments: async () => [], merge: async (_one, _pr, at) => void merged.push(at), log: () => {}, refuse: async () => {},
  };
  const issue = { number: 1, title: "t", labels: ["in-pass", "approved"], trusted: true, dependsOn: [] };
  await mergeOrAsk(kitchen, issue, 100, head);
  assert.deepEqual(merged, [], "not merged without the chef");
  assert.equal(posted.length, 1, "the chef is asked");
  assert.ok(!labels.some(([add]) => add === "in-pass"), "the ticket is not given back to the pass: it would loop for ever");
  assert.ok(labels.some(([add]) => add?.includes("parked:chef")), "it waits for the chef");
});

// A repair of main is never held for the chef because its proof could not be made (#6207).
test("a repair-main approved with an unseen proof is merged with one line saying why; another delivery, or a repair touching a risk zone, still waits for the chef (#6207)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const head = commit({ "app/vue/card.txt": "screen" }, "work");
  sh(clone, "push", "-q", "origin", "work");
  sh(clone, "checkout", "-q", "-b", "risky", "main");
  const risky = commit({ "risk/a.ts": "changed", "app/vue/card.txt": "screen" }, "risky");
  sh(clone, "push", "-q", "origin", "risky");
  const run = async (labels: string[], at: string, branch: string) => {
    const merged: string[] = [], posted: string[] = [], moved: string[][] = [];
    const kitchen: AskingKitchen = {
      act: { comment: async (_n: number, body: string) => (posted.push(body), ""), labels: async (_n: number, add: string[] = [], remove: string[] = []) => void moved.push([add.join(), remove.join()]), open: async () => 0 },
      git, clone, base: "main", branch, zones: ["risk/"], chefRelease: false, design: { reviews: reviewsOfOldKeys({ risk: ["risk/"], design: "chef", screens: ["app/vue/"] }) },
      comments: async () => [], merge: async (_one, _pr, sha) => void merged.push(sha), log: () => {}, refuse: async () => {},
    };
    await mergeOrAsk(kitchen, { number: 1, title: "t", labels, trusted: true, dependsOn: [] }, 100, at);
    return { merged, posted, moved };
  };
  const repair = await run(["in-pass", "approved", "repair-main"], head, "work");
  assert.deepEqual(repair.merged, [head]);
  assert.equal(repair.posted.length, 1);
  assert.match(repair.posted[0] ?? "", /proof of this repair of main was not made/);
  const other = await run(["in-pass", "approved"], head, "work");
  assert.deepEqual(other.merged, []);
  assert.ok(other.moved.some(([add]) => add?.includes("parked:chef")));
  assert.deepEqual((await run(["in-pass", "approved", "repair-main"], risky, "risky")).merged, [], "a risk zone is still judged");
});

// A risk zone judged by a named human (#5982): the request names them, only their answer counts, and their words go to a cook.
test("a request to a named judge: another person's `merge` merges nothing and the ticket waits again; the judge's `merge` merges that very head; the judge's words send it back to a cook; a named judge still judges a change that reopens no leg of the lethal trifecta (#6480)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const head = commit({ "risk/a.ts": "changed" }, "work");
  sh(clone, "push", "-q", "origin", "work");
  const comments: Array<{ author?: string; body: string }> = [];
  const merged: string[] = [], labels: string[][] = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string, tail = "") => (comments.push({ author: "kitchen", body: `${body}${tail}` }), ""), labels: async (_n: number, add: string[] = [], remove: string[] = []) => void labels.push([add.join(), remove.join()]), open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, judges: { zone: () => "alice", release: "chef", design: () => "chef" },
    comments: async () => comments, merge: async (_one, _pr, at) => void merged.push(at), log: () => {}, refuse: async () => {},
  };
  const issue = { number: 1, title: "t", labels: ["in-pass"], trusted: true, dependsOn: [] };
  const pr = { number: 100, issue: 1, checks: "success", conflicting: false } as unknown as Parameters<typeof onChefAnswer>[2];
  await mergeOrAsk(kitchen, issue, 100, head, null);
  assert.deepEqual(merged, []);
  assert.deepEqual(labels.at(-1), ["parked:chef,approved", "in-pass"]);
  assert.equal(comments.length, 1);
  assert.match(comments[0]?.body ?? "", /^The pass approves PR #100, but it touches a risk zone \(risk\/a\.ts\): it waits for alice\.\n\n<!-- brigade:review-request judge=alice pr=100 head=[0-9a-f]{40} images=none change=[0-9a-f]{40} -->$/);
  // Bob answers and lifts the park: it counts for nothing, the ticket is parked again, and a new pass posts no second request.
  comments.push({ author: "bob", body: "merge" });
  assert.equal(await onChefAnswer(kitchen, issue, pr, new Map()), true);
  assert.deepEqual([merged, labels.at(-1)], [[], ["parked:chef", ""]]);
  await mergeOrAsk(kitchen, issue, 100, head, null);
  assert.deepEqual([merged, comments.length], [[], 2]);
  // Alice's `merge`, when the pass judges it again or when she lifts the park: merged on that very head.
  comments.push({ author: "alice", body: "merge" });
  await mergeOrAsk(kitchen, issue, 100, head, null);
  assert.deepEqual(merged, [head]);
  merged.length = 0;
  assert.equal(await onChefAnswer(kitchen, issue, pr, new Map()), true);
  assert.deepEqual(merged, [head]);
  // Alice's words: nothing merges, the ticket goes back to a cook (the kitchen records it), and Bob's `merge` after them changes nothing.
  merged.length = 0;
  comments.push({ author: "alice", body: "Rename the function first." }, { author: "bob", body: "merge" });
  assert.equal(await onChefAnswer(kitchen, issue, pr, new Map()), false);
  assert.deepEqual(merged, []);
  assert.deepEqual(labels.at(-1), ["", "approved"]);
  assert.match(comments.at(-1)?.body ?? "", /^The kitchen: the chef asked for a change\. A cook gets its words\./);
});

test("generated files: a project that declares none has every changed file in the change; a pattern leaves its files out; a malformed entry is refused with its reason", async () => {
  const none = repository();
  none.sh(none.clone, "checkout", "-q", "-b", "work");
  const head = none.commit({ "risk/a.ts": "b\n", "scene.tscn.uid": "uid://abc\n" }, "work");
  assert.deepEqual((await changeOf(none.git, none.clone, "main", head, null)).files, ["risk/a.ts", "scene.tscn.uid"]);
  const declared = repository({ generatedFiles: ["**/*.uid", "gen/**", "/abs", "../up", 3, ""] });
  declared.sh(declared.clone, "checkout", "-q", "-b", "work");
  const other = declared.commit({ "risk/a.ts": "b\n", "a/scene.tscn.uid": "x", "gen/x/y.txt": "y", "keep/gen.txt": "z" }, "work");
  assert.deepEqual((await changeOf(declared.git, declared.clone, "main", other, null)).files, ["keep/gen.txt", "risk/a.ts"]);
  const read = readGeneratedFiles(JSON.stringify({ generatedFiles: ["**/*.uid", "/abs", "../up", 3, "", "!x"] }));
  assert.deepEqual(read.keep("a.uid\0b.txt\0"), ["b.txt"]);
  assert.equal(read.refused.length, 5);
  assert.match(read.refused[0] ?? "", /"\/abs": a glob from the repository root/);
  assert.match(readGeneratedFiles('{"generatedFiles":"/x"}').refused[0] ?? "", /"\/x": a glob/);
});

// #6153 was asked 11 times for 3 changes of its risk file: each merge of main that conflicted in a test or a doc asked the chef again (#6372).
test("the chef is asked again only when a file the rule covers changed since the version shown, and the request names those files only; a conflict or a change elsewhere goes through the pass alone (#6372, 1, 2, 3)", async () => {
  const { clone, sh, commit, git } = repository();
  commit({ "docs.md": "d0\n", "risk/b.ts": "b0\n" }, "base files");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "-b", "work");
  const comments: Array<{ body: string }> = [];
  const merged: string[] = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string, tail = "") => (comments.push({ body: `${body}${tail}` }), ""), labels: async () => {}, open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, comments: async () => comments, merge: async (_one, _pr, at) => void merged.push(at), log: () => {}, refuse: async () => {},
  };
  const issue = { number: 1, title: "t", labels: ["in-pass"], trusted: true, dependsOn: [] };
  await mergeOrAsk(kitchen, issue, 100, commit({ "risk/a.ts": "a\nmine\n", "docs.md": "d-mine\n" }, "work"));
  comments.push({ body: "merge" });
  // Twice, main changes the delivery's doc line and a risk file the delivery does not touch, and the cook merges it, settling the doc's conflict by hand.
  for (const round of [1, 2]) {
    sh(clone, "checkout", "-q", "main");
    commit({ "docs.md": `d-main ${round}\n`, "risk/b.ts": `b-main ${round}\n` }, `main moves ${round}`);
    sh(clone, "push", "-q", "origin", "HEAD:main");
    sh(clone, "checkout", "-q", "work");
    assert.throws(() => sh(clone, "merge", "-q", "--no-edit", "origin/main"), /Command failed/, "the doc conflicts");
    const updated = commit({ "docs.md": `d-mine and d-main ${round}\n` }, `merge main ${round}`);
    await mergeOrAsk(kitchen, issue, 100, updated);
    assert.equal(comments.length, 2, `merge of main ${round}: the chef is not asked again`);
    assert.equal(merged.at(-1), updated, "the approval holds");
  }
  // A change outside the risk zone: the pass's alone.
  const elsewhere = commit({ "docs.md": "again\n", "lib.ts": "x" }, "elsewhere");
  await mergeOrAsk(kitchen, issue, 100, elsewhere);
  assert.equal(comments.length, 2);
  assert.equal(merged.at(-1), elsewhere);
  // The risk file changes, beside a doc: asked again, naming the risk file alone (not the doc, nor main's risk/b.ts).
  await mergeOrAsk(kitchen, issue, 100, commit({ "risk/a.ts": "a\nmine\nmore\n", "docs.md": "and again\n" }, "own change"));
  assert.equal(comments.length, 3);
  assert.match(comments[2]?.body ?? "", /: it waits for the chef\. Changed since the version last shown: risk\/a\.ts\.\n/);
  comments.push({ body: "merge" });
  // Main changes the risk file's own line, and the cook settles that conflict: a covered file changed, so the chef is asked, and told which.
  sh(clone, "checkout", "-q", "main");
  commit({ "risk/a.ts": "a\nmain's\n" }, "main changes the risk file");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "work");
  assert.throws(() => sh(clone, "merge", "-q", "--no-edit", "origin/main"), /Command failed/, "the risk file conflicts");
  await mergeOrAsk(kitchen, issue, 100, commit({ "risk/a.ts": "a\nmain's\nmine\nmore\n" }, "merge main into the risk file"));
  assert.equal(comments.length, 5);
  assert.match(comments[4]?.body ?? "", /Changed since the version last shown: risk\/a\.ts\.\n/);
});

test("with screens no display could show, the chef is asked again only when a risk file or a file of the screens' review changed, not for a change elsewhere (#6372, 1, 2)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const comments: Array<{ body: string }> = [];
  const kitchen: AskingKitchen = {
    act: { comment: async (_n: number, body: string, tail = "") => (comments.push({ body: `${body}${tail}` }), ""), labels: async () => {}, open: async () => 0 },
    git, clone, base: "main", branch: "work", zones: ["risk/"], chefRelease: false, design: { reviews: reviewsOfOldKeys({ risk: ["risk/"], design: "chef", screens: ["app/vue/"] }) },
    comments: async () => comments, merge: async () => assert.fail("never merged unseen"), log: () => {}, refuse: async () => {},
  };
  const issue = { number: 1, title: "t", labels: ["in-pass", "approved"], trusted: true, dependsOn: [] };
  await mergeOrAsk(kitchen, issue, 100, commit({ "app/vue/card.txt": "screen", "lib/x.ts": "x" }, "work"));
  assert.equal(comments.length, 1);
  await mergeOrAsk(kitchen, issue, 100, commit({ "lib/x.ts": "y", "notes.md": "n" }, "elsewhere"));
  assert.equal(comments.length, 1, "a file no review covers asks nothing again");
  await mergeOrAsk(kitchen, issue, 100, commit({ "app/vue/card.txt": "screen 2", "lib/x.ts": "z" }, "screen"));
  assert.equal(comments.length, 2);
  assert.match(comments[1]?.body ?? "", /Changed since the version last shown: app\/vue\/card\.txt\.\n/);
});

test("a covered file the base deleted while the delivery kept it changed is another change, though the merged tree keeps the delivery's file (#6372, 1)", async () => {
  const { clone, sh, commit, git } = repository();
  sh(clone, "checkout", "-q", "-b", "work");
  const first = commit({ "risk/a.ts": "a\nmine\n" }, "work");
  const prior = { head: first, change: (await changeOf(git, clone, "main", first, ["risk/"])).change };
  sh(clone, "checkout", "-q", "main");
  sh(clone, "rm", "-q", "risk/a.ts");
  sh(clone, "commit", "-qm", "main deletes it");
  sh(clone, "push", "-q", "origin", "HEAD:main");
  sh(clone, "checkout", "-q", "work");
  assert.throws(() => sh(clone, "merge", "-q", "--no-edit", "origin/main"), /Command failed/, "modify/delete");
  const kept = commit({ "risk/a.ts": "a\nmine\n" }, "keep it");
  const again = await changeOf(git, clone, "main", kept, ["risk/"], prior);
  assert.notEqual(again.change, prior.change);
  assert.deepEqual(again.since, ["risk/a.ts"]);
});
