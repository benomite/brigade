// The second of a card on a GitLab project: the same guard and the same limits as on GitHub — its own card only, its own project only
// (a path of subgroups included), no push, no code change, the same quoting — and its words name GitLab's page for the card.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { argumentsOfCard, argumentsOfTurn } from "../../../src/engine/claude.ts";
import { contextOfCard, verdictOfCall, type Card } from "../../../src/second/card/guard.ts";
import { ticketStoreOfFolder } from "../../../src/second/card/store.ts";

const CARD: Card = { depot: "bobl/tools/mirrorlab", numero: 614, ticketStore: "gitlab" };
const GESTURES = `'${process.execPath}' '${join(import.meta.dirname, "../../../src/gestures/gestures.ts")}'`;
const gesture = (words: string, repository = CARD.depot) => `${GESTURES} ${repository} ${words}`;
const bash = (command: string) => verdictOfCall({ tool_name: "Bash", tool_input: { command } }, CARD);

describe("the guard of the second of a GitLab card", () => {
  test("refuses a write on another issue, another project, a push, a code change, an unquoted body", () => {
    for (const command of [
      gesture("ticket comment 7 --body hi"),
      gesture("ticket close 7"),
      gesture("ticket label 7 --add prio:1"),
      gesture("delivery comment 9 --body hi"),
      gesture("ticket comment 614 --body hi", "other/mirrorlab"),
      gesture("ticket comment 614 --body hi", "bobl/tools"),
      gesture("ticket comment 614 --body hi", "bobl/tools/mirrorlab/extra"),
      gesture("ticket open --title x --body y"),
      "git push origin main",
      "git commit -m x",
      "git -c core.pager=x log",
      "glab issue note 614 -m hi",
      "glab api -X PUT projects/1/issues/614",
      "glab mr merge 9",
      gesture("ticket comment 614 --body a & b"),
      gesture("ticket comment 614 --body a;b"),
      gesture("ticket comment 614 --body $X"),
      gesture("ticket comment 614 --body \"a $X\""),
      gesture("ticket comment 614 --body hi > /tmp/x"),
      `echo ok && ${gesture("ticket close 7")}`,
    ]) assert.equal(bash(command).ok, false, command);
    assert.equal(verdictOfCall({ tool_name: "Edit", tool_input: {} }, CARD).ok, false);
  });

  test("a refusal of glab names the gestures command", () => {
    const verdict = bash("glab issue view 614");
    assert.equal(verdict.ok, false);
    assert.match(!verdict.ok ? verdict.motif : "", /gestures\.ts' bobl\/tools\/mirrorlab/);
  });

  test("lets it read, and comment and label its own card", () => {
    for (const command of [
      gesture("ticket read 614"),
      gesture("ticket read 7"),
      gesture("ticket list --search 'a & b?'"),
      gesture("delivery read 9", "other/repo"),
      gesture("ticket comment 614 --body 'Done; see `x` & $HOME?\nSecond line'"),
      gesture("ticket label 614 --add prio:1 --remove prio:2"),
      gesture("ticket close 614"),
      gesture("delivery comment 614 --body hi"),
      "git log --oneline",
      "git diff main",
    ]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("a card of GitHub is judged as ever: no store, same verdicts", () => {
    const github: Card = { depot: "BOBL-tech/mirrorlab", numero: 614 };
    const call = (command: string) => verdictOfCall({ tool_name: "Bash", tool_input: { command } }, github);
    assert.equal(call(gesture("ticket comment 614 --body hi", github.depot)).ok, true);
    assert.equal(call(gesture("ticket comment 7 --body hi", github.depot)).ok, false);
  });
});

describe("the words and the launch of a GitLab card's second", () => {
  test("the context names the card's page on GitLab; GitHub's keeps its own", () => {
    assert.match(contextOfCard(CARD), /https:\/\/gitlab\.com\/bobl\/tools\/mirrorlab\/-\/issues\/614/);
    assert.doesNotMatch(contextOfCard(CARD), /github\.com/);
    assert.match(contextOfCard({ depot: "a/b", numero: 3 }), /https:\/\/github\.com\/a\/b\/issues\/3/);
  });

  test("the guard script gets the store, and says GitLab's page at the opening", () => {
    const script = join(import.meta.dirname, "../../../src/second/card/guard.ts");
    const context = JSON.parse(execFileSync(process.execPath, [script, "context", CARD.depot, "614", "gitlab"], { encoding: "utf8" })).hookSpecificOutput;
    assert.match(context.additionalContext, /gitlab\.com\/bobl\/tools\/mirrorlab\/-\/issues\/614/);
    const refused = JSON.parse(execFileSync(process.execPath, [script, "guard", CARD.depot, "614", "gitlab"], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command: gesture("ticket close 7") } }), encoding: "utf8" })).hookSpecificOutput;
    assert.equal(refused.permissionDecision, "deny");
  });

  test("the launch carries the store for GitLab only: a GitHub card's arguments are unchanged", () => {
    const guard = (args: string[]) => JSON.parse(args[args.indexOf("--settings") + 1] ?? "").hooks.PreToolUse[0].hooks[0].command as string;
    assert.match(guard(argumentsOfCard({ node: "/usr/bin/node", depot: CARD.depot, numero: 614, ticketStore: "gitlab", reprise: false })), /'614' 'gitlab'$/);
    assert.match(guard(argumentsOfCard({ node: "/usr/bin/node", depot: "a/b", numero: 614, reprise: false })), /'614'$/);
  });

  test("a project's store is read from its kitchen.json: GitLab only when it says so", (t) => {
    const folder = mkdtempSync(join(tmpdir(), "brigade-5772-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    assert.equal(ticketStoreOfFolder(folder), "github");
    mkdirSync(join(folder, ".brigade"));
    writeFileSync(join(folder, ".brigade", "kitchen.json"), JSON.stringify({ ticketStore: "gitlab" }));
    assert.equal(ticketStoreOfFolder(folder), "gitlab");
    writeFileSync(join(folder, ".brigade", "kitchen.json"), "{ not json");
    assert.equal(ticketStoreOfFolder(folder), "github");
  });
});

describe("the parking command of the second of a GitLab card", () => {
  const launch = `'${process.execPath}' '${join(import.meta.dirname, "../../../src/second/parking.ts")}'`;

  test("a GitLab card's turn receives the hook command with gitlab", () => {
    const args = argumentsOfTurn({ node: "node", depot: CARD.depot, numero: CARD.numero, ticketStore: "gitlab" }, "hi", undefined);
    const hooks = JSON.parse(args[args.indexOf("--settings") + 1] ?? "").hooks;
    const commands: string[] = hooks.SessionStart.map((entry: { hooks: { command: string }[] }) => entry.hooks[0]?.command ?? "");
    assert.ok(commands.some((command) => /parking\.ts' 'context' 'bobl\/tools\/mirrorlab' 'gitlab'$/.test(command)), commands.join("\n"));
    const github = argumentsOfTurn({ node: "node", depot: "o/r", numero: 1 }, "hi", undefined);
    assert.doesNotMatch(github[github.indexOf("--settings") + 1] ?? "", /'gitlab'/);
  });

  test("the guard accepts --gitlab before the verb for its card only, and refuses it on a GitHub card", () => {
    assert.deepEqual(bash(`${launch} --gitlab park ${CARD.depot}#614 --who a --what b --until 2027-01-01`), { ok: true });
    assert.deepEqual(bash(`${launch} --gitlab unpark ${CARD.depot}#614`), { ok: true });
    assert.equal(bash(`${launch} --gitlab park ${CARD.depot}#7`).ok, false);
    const github: Card = { depot: "o/r", numero: 614 };
    assert.equal(verdictOfCall({ tool_name: "Bash", tool_input: { command: `${launch} --gitlab park o/r#614` } }, github).ok, false);
  });
});
