// #5401 — le second d'une carte : son crochet de garde n'écrit que sur l'issue de sa carte, ses arguments de lancement
// portent son rôle, son crochet et sa carte, et ceux du second du projet ne changent pas. Le rôle dit l'essentiel.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { hooksOfParking } from "../../../src/second/hook-of-parking.ts";
import { argumentsOfSecond, ROLE_OF_SECOND, settingsOfSecond } from "../../../src/second/launch.ts";
import { argumentsOfCard, hooksOfCard, ROLE_OF_CARD } from "../../../src/second/card/launch.ts";
import { verdictOfCall, type Card } from "../../../src/second/card/guard.ts";

const CARD: Card = { depot: "BOBL-tech/mirrorlab", numero: 614 };
const bash = (command: string) => verdictOfCall({ tool_name: "Bash", tool_input: { command } }, CARD);

describe("le crochet de garde de la carte", () => {
  test("refuse d'écrire sur une autre issue", () => {
    for (const command of [
      "gh issue comment 7 --body hi",
      "gh issue edit 7 --add-label prio:1",
      "gh issue close 7",
      "gh issue reopen 7",
      "gh api repos/BOBL-tech/mirrorlab/issues/7/comments -f body=hi",
      "gh api -X PATCH repos/BOBL-tech/mirrorlab/issues/7 -f state=closed",
      "gh pr merge 9",
      "gh issue comment 7 --repo other/repo --body hi",
      "gh issue comment 614 --repo other/repo --body hi",
      "gh issue create --title x",
      "echo ok && gh issue close 7",
      "gh issue comment 7 --body 'a; b' | cat",
      "gh api -XPATCH repos/BOBL-tech/mirrorlab/issues/7 -f state=closed",
      "gh api -XDELETE repos/BOBL-tech/mirrorlab/issues/comments/7",
      "gh api -XPOST repos/BOBL-tech/mirrorlab/issues/7/comments",
      "gh api --method=PATCH repos/BOBL-tech/mirrorlab/issues/7",
      "gh api repos/BOBL-tech/mirrorlab/issues/7/comments -fbody=hi",
      "gh api repos/BOBL-tech/mirrorlab/issues/7/comments --raw-field=body=hi",
      "gh api -X PUT repos/other/repo/issues/614/lock",
      "GH_REPO=other/repo gh issue close 614",
      "env GH_REPO=other/repo gh issue close 614",
      "gh issue comment --body 614 7",
      "gh issue edit -b 614 7 --add-label x",
      "gh issue close 614 -Rother/repo",
      "gh issue edit 614 7 --add-label x",
      "gh pr edit --add-reviewer 614 7",
      "gh pr merge --author-email 614 7",
    ]) {
      const verdict = bash(command);
      assert.equal(verdict.ok, false, command);
      assert.ok(!verdict.ok && verdict.motif.length > 0);
    }
  });

  test("laisse passer les mêmes commandes sur sa propre carte", () => {
    for (const command of [
      "gh issue comment 614 --body hi",
      "gh issue comment #614 --body 'close 7; done'",
      "gh issue edit 614 --add-label prio:1",
      "gh issue close 614",
      "gh issue close https://github.com/BOBL-tech/mirrorlab/issues/614",
      "gh issue comment 614 --repo BOBL-tech/mirrorlab --body hi",
      "gh api repos/BOBL-tech/mirrorlab/issues/614/comments -f body=hi",
      "gh api -X PATCH repos/BOBL-tech/mirrorlab/issues/614 -f state=closed",
      "gh api -XPATCH repos/BOBL-tech/mirrorlab/issues/614 -fstate=closed",
      "GH_REPO=BOBL-tech/mirrorlab gh issue close 614",
      "gh issue comment --body 7 614",
    ]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("laisse tout lire", () => {
    for (const command of [
      "gh issue view 7 --comments",
      "gh issue view 614 --repo other/repo",
      "gh issue list --search 'close'",
      "gh pr view 9",
      "gh api repos/BOBL-tech/mirrorlab/issues/7/comments",
      "gh api graphql -f query='query { viewer { login } }'",
      "git log --oneline && git diff main",
      "git -C /tmp status",
      "ls",
    ]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("refuse de pousser et de changer le code", () => {
    for (const command of ["git push", "git push origin main", "git -C /x push", "git commit -am x", "git checkout -b x", "git reset --hard", "cd x && git push --force"]) {
      assert.equal(bash(command).ok, false, command);
    }
  });

  test("refuse les outils d'édition de fichier", () => {
    for (const tool of ["Edit", "Write", "MultiEdit", "NotebookEdit"]) assert.equal(verdictOfCall({ tool_name: tool, tool_input: {} }, CARD).ok, false, tool);
    assert.equal(verdictOfCall({ tool_name: "Read", tool_input: {} }, CARD).ok, true);
  });

  test("le script refuse sur la sortie, avec son motif, et laisse passer une lecture", () => {
    const script = join(import.meta.dirname, "../../../src/second/card/guard.ts");
    const run = (command: string) => execFileSync(process.execPath, [script, "guard", CARD.depot, String(CARD.numero)], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }), encoding: "utf8" });
    const refused = JSON.parse(run("gh issue close 7")).hookSpecificOutput;
    assert.equal(refused.permissionDecision, "deny");
    assert.match(refused.permissionDecisionReason, /#614/);
    assert.equal(run("gh issue view 7"), "");
    const context = JSON.parse(execFileSync(process.execPath, [script, "context", CARD.depot, "614"], { encoding: "utf8" })).hookSpecificOutput;
    assert.match(context.additionalContext, /#614 of BOBL-tech\/mirrorlab/);
  });
});

describe("les arguments de lancement du second d'une carte", () => {
  const parking = hooksOfParking({ node: "/usr/bin/node", cible: { nom: "mirrorlab", depot: CARD.depot } });
  const args = argumentsOfCard({ node: "/usr/bin/node", depot: CARD.depot, numero: CARD.numero, reprise: false, others: [parking] });

  test("portent le rôle de la carte, le crochet de garde, le numéro et le dépôt", () => {
    assert.equal(args[args.indexOf("--append-system-prompt-file") + 1], ROLE_OF_CARD);
    assert.notEqual(ROLE_OF_CARD, ROLE_OF_SECOND);
    const hooks = JSON.parse(args[args.indexOf("--settings") + 1] ?? "").hooks;
    const guard = hooks.PreToolUse[0].hooks[0].command;
    assert.match(guard, /guard\.ts' 'guard' 'BOBL-tech\/mirrorlab' '614'/);
    assert.match(hooks.SessionStart[0].hooks[0].command, /'context' 'BOBL-tech\/mirrorlab' '614'/);
    assert.equal(hooks.SessionStart.length, 2, "le parking du second reste");
    assert.deepEqual(hooks.PreToolUse, hooksOfCard({ node: "/usr/bin/node", depot: CARD.depot, numero: CARD.numero }).PreToolUse);
  });

  test("la reprise ajoute --continue, comme le second du projet", () => {
    assert.equal(argumentsOfCard({ node: "n", depot: CARD.depot, numero: 1, reprise: true })[0], "--continue");
  });

  test("ceux du second du projet ne changent pas : même rôle, mêmes crochets, aucun garde", () => {
    const project = argumentsOfSecond({ reprise: false, reglages: settingsOfSecond(parking) });
    assert.deepEqual(project, ["--append-system-prompt-file", ROLE_OF_SECOND, "--settings", JSON.stringify({ hooks: parking })]);
    assert.ok(!project.join(" ").includes("PreToolUse"));
  });
});

describe("le rôle de la carte", () => {
  const ROLE = readFileSync(ROLE_OF_CARD, "utf8");
  test("lit l'issue et ses commentaires d'abord, écrit chaque décision sur l'issue dans le même tour, n'agit sur aucune autre carte", () => {
    assert.match(ROLE, /Read the issue first[^\n]*gh issue view <n>[^\n]*--comments/);
    assert.match(ROLE, /Write every decision back to the issue, in the same turn/);
    assert.match(ROLE, /Act on no other card/);
    assert.match(ROLE, /write no code and you merge nothing/);
  });
});
