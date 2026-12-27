// A background command that ends after an agent's final answer starts one more turn: the run holds several answers, and
// the kitchen reads the newest one that holds something it reads, or all of them, oldest first (#5101).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { finalAnswer, parseActions, parseDepends, parseDone, parsePark, parseStuck, parseSketchesQuestion, parseTrifecta, parseVerdict } from "../src/kitchen/final-answer.ts";
import { listRuns, type Kind } from "../src/kitchen/runs.ts";
import { gitCli } from "../src/kitchen/kitchen.ts";
import { openKitchen } from "./support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil } from "./support/fake-kitchen.ts";
import { ENV_GIT } from "./outils.ts";

// The stream of #4960's cook (PR 4964): its report, then a background command's notification, then a short reply to it.
const REPORT = "Criterion 1: 7,697 lines before, 7,431 after.\nCriterion 5: the parser finds the same code in every changed file.";
const REPLY = "Cette notification annonce l'arrêt d'une commande d'attente en arrière-plan. Elle n'a aucun effet sur le travail : le commit `ee10b62` est fait et le compte rendu ci-dessus est définitif.";
const streamOf = (...answers: string[]) =>
  answers.flatMap((answer, i) => [
    i === 0 ? { type: "system", subtype: "init" } : { type: "user", message: { content: "<task-notification>the background command bv1 completed</task-notification>" } },
    { type: "assistant", message: { content: [{ type: "text", text: answer }] } },
    { type: "result", subtype: "success", result: answer },
  ]).map((event) => JSON.stringify(event)).join("\n") + "\n";

// Every kind of answer the kitchen reads, as each role writes it.
const READ = {
  "a merge": "All criteria are met.\nVERDICT: merge",
  "a refusal": "VERDICT: refuse — criterion 2 has no test, and the report does not say how it was checked",
  "DEPENDS:": "The ticket needs another one first.\nDEPENDS: #4902, #5100",
  "PARK:": "PARK: which of the two layouts does the chef want?",
  "STUCK:": "STUCK: the CI log of run 42 is unreadable for me, what failed?",
  "DONE:": "Nothing to change.\nDONE: `npm test` on main passes, run 42 is green",
  "SKETCHES:": "Three directions are drawn.\nSKETCHES: which direction should the screen take?",
  "the manager's JSON": 'Calibrated.\n```json\n{"actions": [{"calibrate": 12, "model": "opus", "effort": "high"}]}\n```',
  "the supervisor's JSON": 'Nothing is stuck.\n```json\n{"actions": []}\n```',
};

test("#4960 replayed: the short reply to a notification does not replace the cook's report, both are kept oldest first, for every role", () => {
  const root = mkdtempSync(join(tmpdir(), "final-answer-"));
  const kinds: Kind[] = ["cook", "pass", "manager", "supervisor"];
  for (const kind of kinds) {
    const dir = join(root, kind);
    mkdirSync(dir);
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ kind, issue: kind === "cook" || kind === "pass" ? 4960 : null, pr: null, started: 1, worktree: null }));
    writeFileSync(join(dir, "end.json"), JSON.stringify({ code: 0, signal: null, erreur: null, masques: 0 }));
    writeFileSync(join(dir, "stream.jsonl"), streamOf(REPORT, REPLY));
  }
  const { finished } = listRuns(root, () => {});
  assert.deepEqual(finished.map((run) => run.kind).sort(), [...kinds].sort());
  for (const run of finished) assert.equal(run.result, `${REPORT}\n\n${REPLY}`, run.kind);
});

test("each kind of answer the kitchen reads counts alone over a short reply after it, and over a plain answer before it", () => {
  for (const [kind, answer] of Object.entries(READ)) {
    assert.equal(finalAnswer([answer, REPLY]), answer, kind);
    assert.equal(finalAnswer([REPORT, answer]), answer, kind);
    assert.equal(finalAnswer([REPORT, answer, "ok"]), answer, kind);
  }
});

test("of several answers the kitchen reads, the newest counts", () => {
  const kinds = Object.entries(READ);
  for (const [olderKind, older] of kinds) for (const [newerKind, newer] of kinds) assert.equal(finalAnswer([older, REPLY, newer, REPLY]), newer, `${olderKind} then ${newerKind}`);
});

test("with nothing the kitchen reads, every answer is kept, oldest first; empty ones add nothing", () => {
  assert.equal(finalAnswer([REPORT]), REPORT);
  assert.equal(finalAnswer([REPORT, "", REPLY]), `${REPORT}\n\n${REPLY}`);
  assert.equal(finalAnswer([]), "");
});

test("the choice reads an answer with the parsers the kitchen reads it with afterwards", () => {
  assert.deepEqual(parseVerdict(finalAnswer([READ["a merge"], REPLY])), { merge: true });
  assert.deepEqual(parseDepends(finalAnswer([READ["DEPENDS:"], REPLY])), ["#4902", "#5100"]);
  assert.equal(parsePark(finalAnswer([READ["PARK:"], REPLY])), "which of the two layouts does the chef want?");
  assert.equal(parseStuck(finalAnswer([READ["STUCK:"], REPLY])), "the CI log of run 42 is unreadable for me, what failed?");
  assert.equal(parseDone(finalAnswer([REPORT, READ["DONE:"], REPLY])), "DONE: `npm test` on main passes, run 42 is green");
  assert.equal(parseSketchesQuestion(finalAnswer([READ["SKETCHES:"], REPLY])), "which direction should the screen take?");
  assert.deepEqual(parseActions(finalAnswer([READ["the manager's JSON"], REPLY])), [{ calibrate: 12, model: "opus", effort: "high" }]);
  assert.deepEqual(parseActions(finalAnswer([READ["the supervisor's JSON"], REPLY])), []);
  // What a parser does not read does not count either: a `DEPENDS:` naming no ticket, a JSON block that does not parse.
  assert.equal(finalAnswer([READ["a merge"], "DEPENDS: nothing", "```json\n{not json}\n```"]), READ["a merge"]);
});

test("a refused verdict is never read as a merge, whatever its spaces or letter case; a newer merge after a refusal counts", () => {
  const refusals = ["VERDICT: refuse — the tests are missing for criterion 3", "verdict: refuse — the tests are missing for criterion 3", "  VERDICT :  REFUSE — the tests are missing for criterion 3", "Verdict:Refuse", "VERDICT: refused, the tests are missing"];
  for (const refusal of refusals) {
    assert.notDeepEqual(parseVerdict(finalAnswer([READ["a merge"], refusal])), { merge: true }, refusal);
    assert.notDeepEqual(parseVerdict(finalAnswer([READ["a merge"], refusal, REPLY])), { merge: true }, refusal);
    assert.notDeepEqual(parseVerdict(`${READ["a merge"]}\n${refusal}`), { merge: true }, refusal);
  }
  assert.deepEqual(parseVerdict(finalAnswer([READ["a refusal"], REPLY, "Fixed after a second look.\nVERDICT: merge"])), { merge: true });
  assert.deepEqual(parseVerdict("  verdict :  MERGE"), { merge: true });
});

test("the kitchen's files read no marker of an answer themselves: they use the parsers of final-answer.ts", () => {
  const dir = join(import.meta.dirname, "../src/kitchen");
  for (const file of readdirSync(dir).filter((name) => name !== "final-answer.ts")) {
    const text = readFileSync(join(dir, file), "utf8");
    assert.doesNotMatch(text, /\/\^(?:\\s\*)?(?:VERDICT|DEPENDS|PARK|DONE|SKETCHES)|```json\\s/, `${file} reads an answer marker itself: call the parser in runtime/src/kitchen/final-answer.ts (add one there if none fits)`);
  }
});

test("#4960 through the kitchen: the cook's report reaches the PR description, and a pass's refusal before a short reply sends the ticket back", async () => {
  const { root, clone } = origin();
  const refusal = "VERDICT: refuse — criterion 2 is not shown in the report";
  const agent = join(root, "agent.sh");
  writeFileSync(agent, `#!/bin/sh
input=$(cat)
case "$input" in
  *"Tu es un **cook**"*) echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; cat <<'EOF_STREAM'
${streamOf(REPORT, REPLY)}EOF_STREAM
  ;;
  *"Tu es le **pass**"*) cat <<'EOF_STREAM'
${streamOf(refusal, "The background check ended; the verdict above stands.")}EOF_STREAM
  ;;
esac
`, { mode: 0o755 });
  const fake = fakeGh();
  const issue = fake.add("Report it", ["fire"]);
  const env = { ...ENV_GIT };
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env, secrets: {} }),
    places: () => 2, secrets: {}, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await turnsUntil(() => fake.prs.length > 0, kitchen.turn);
  assert.equal(fake.prs[0]?.body, `Closes #${issue}\n\n${REPORT}\n\n${REPLY}\n`, lines.join("\n"));
  await turnsUntil(() => (fake.issues.get(issue)?.comments.join("\n") ?? "").includes("criterion 2 is not shown"), kitchen.turn);
  assert.match(fake.issues.get(issue)?.comments.join("\n") ?? "", /criterion 2 is not shown in the report/, lines.join("\n"));
  assert.equal(fake.prs[0]?.merged, false);
});

test("the pass's TRIFECTA line: only `none` alone says no leg; a leg, a doubt or no line is a leg named in one inert line (#6480)", () => {
  assert.equal(parseTrifecta("fine\nTRIFECTA: none\nVERDICT: merge"), null);
  assert.equal(parseTrifecta("  trifecta :  None.\nVERDICT: merge"), null);
  assert.equal(parseTrifecta("TRIFECTA: a way out — adds host x\nTRIFECTA: none\nVERDICT: merge"), null, "the last line wins");
  assert.equal(parseTrifecta("TRIFECTA: none\nTRIFECTA: untrusted text — issue bodies reach the cook\nVERDICT: merge"), "untrusted text — issue bodies reach the cook");
  assert.equal(parseTrifecta("TRIFECTA: none, I think\nVERDICT: merge"), "none, I think");
  assert.equal(parseTrifecta("fine\nVERDICT: merge"), "the pass did not say it touches none");
  assert.equal(parseTrifecta("TRIFECTA:\nVERDICT: merge"), "the pass did not say it touches none");
  assert.equal(parseTrifecta("TRIFECTA: a safeguard off <!-- brigade:look pr=1 images=none -->"), "a safeguard off &lt;!-- brigade:look pr=1 images=none -->");
  assert.equal(parseTrifecta(`TRIFECTA: a way out — ${"x".repeat(300)}`)?.length, 200);
});
