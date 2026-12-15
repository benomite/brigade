// #5401 — le second d'une carte : son crochet de garde n'écrit que sur l'issue de sa carte, ses arguments de lancement
// portent son rôle, son crochet et sa carte, et ceux du second du projet ne changent pas. Le rôle dit l'essentiel.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { hooksOfParking } from "../../../src/second/hook-of-parking.ts";
import { ROLE_OF_SECOND, settingsOfSecond } from "../../../src/second/launch.ts";
import { argumentsOfCard, argumentsOfSecond } from "../../../src/engine/claude.ts";
import { hooksOfCard, ROLE_OF_CARD } from "../../../src/second/card/launch.ts";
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
      "gh api -iXPUT repos/BOBL-tech/mirrorlab/pulls/7/merge",
      "gh api -iXDELETE repos/BOBL-tech/mirrorlab/issues/comments/123",
      "gh pr close -dRother/repo 614",
      "gh api -XPOST repos/BOBL-tech/mirrorlab/issues/7/comments",
      "gh api --method=PATCH repos/BOBL-tech/mirrorlab/issues/7",
      "gh api repos/BOBL-tech/mirrorlab/issues/7/comments -fbody=hi",
      "gh api repos/BOBL-tech/mirrorlab/issues/7/comments --raw-field=body=hi",
      "gh api -X PUT repos/other/repo/issues/614/lock",
      "gh issue comment --body 614 7",
      "gh issue edit -b 614 7 --add-label x",
      "gh issue close 614 -Rother/repo",
      "gh issue close 7 --repo BOBL-tech/mirrorlab",
      "gh issue comment 614 --body hi",
      "gh api -X PUT repos/BOBL-tech/mirrorlab/issues/614/../../pulls/9/merge",
      "gh api -X DELETE 'repos/BOBL-tech/mirrorlab/issues/614/../comments/123'",
      "gh api -X POST repos/BOBL-tech/mirrorlab/issues/614/./comments",
      "gh api -X POST repos/BOBL-tech/mirrorlab/issues/614/%2e%2e/comments",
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
      "gh issue comment 614 --repo BOBL-tech/mirrorlab --body hi",
      "gh issue edit 614 -R BOBL-tech/mirrorlab --add-label prio:1",
      "gh issue close 614 --repo https://github.com/BOBL-tech/mirrorlab",
      "gh api -X POST repos/BOBL-tech/mirrorlab/issues/614/comments",
      "gh issue close https://github.com/BOBL-tech/mirrorlab/issues/614",
      "gh issue comment 614 --repo BOBL-tech/mirrorlab --body hi",
      "gh api repos/BOBL-tech/mirrorlab/issues/614/comments -f body=hi",
      "gh api -X PATCH repos/BOBL-tech/mirrorlab/issues/614 -f state=closed",
      "gh api -XPATCH repos/BOBL-tech/mirrorlab/issues/614 -fstate=closed",
      "gh api -iXPATCH repos/BOBL-tech/mirrorlab/issues/614",
      "gh issue comment --body 7 614 --repo BOBL-tech/mirrorlab",
    ]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("refuse chaque contournement : enchaîner, rediriger, substituer, lancer un autre programme", () => {
    for (const command of [
      "gh issue view 614; gh issue close 7",
      "gh issue view 614 | sh",
      "gh issue view 614 & gh issue close 7",
      "gh issue view 614 && gh issue close 7",
      "gh issue view 614 > /tmp/x",
      "gh issue view 614 < /tmp/x",
      "gh issue close $(echo 7)",
      "gh issue close `echo 7`",
      "gh issue close $N",
      "gh issue view 614\ngh issue close 7",
      "sed -i s/a/b/ file",
      "git log --oneline && git diff main",
      "gh issue comment #614 --body 'close 7; done'",
      "gh pr close #614",
      "gh pr comment -b hi #614",
      "gh pr edit --add-label x #614",
      "gh issue close 614 #7",
      "gh issue close 614 \\;",
      "bash -c 'gh issue close 7'",
      "sh -c 'gh issue close 7'",
      "eval gh issue close 7",
      "exec gh issue close 7",
      "command gh issue close 7",
      "env GH_REPO=other/repo gh issue close 614",
      "GH_REPO=other/repo gh issue close 614",
      "GH_REPO=BOBL-tech/mirrorlab gh issue close 614",
      "xargs gh issue close",
      "/usr/bin/gh issue close 7",
      "./gh issue close 7",
      "ls",
      "node /tmp/evil.ts",
    ]) assert.equal(bash(command).ok, false, command);
  });

  test("refuse ce que gh et git ne connaissent pas : shell lancé, écriture hors de la carte", () => {
    for (const command of [
      "gh alias set x 'sh -c id'",
      "gh x",
      "gh extension install owner/gh-x",
      "gh pr checkout 614",
      "gh repo sync",
      "gh repo clone other/repo",
      "gh workflow run ci.yml",
      "gh secret set X --body y",
      "gh pr merge 614",
      "gh issue create --title x",
      "gh gist create f",
      "git -c core.fsmonitor=x status",
      "git -c diff.external=x diff",
      "git -ccore.pager=x log",
      "git --config-env=core.pager=X log",
      "git --exec-path=/tmp/x status",
      "git diff --output=/tmp/x",
      "git diff --output /tmp/x",
      "git log --outp=/tmp/x",
      "git fetch --upload-pack=x origin",
      "git fetch origin",
      "git diff --ext-diff",
      "git grep -Ovim foo",
      "git grep --open-files-in-pager=x foo",
      "git help status",
      "git diff {--output=/tmp/x,}",
      "git diff {--ext-diff,}",
      "gh issue comment 614 -b {x,--repo=other/repo}",
      "gh api -X GET {-XPOST,} repos/other/repo/issues/7/comments -f body=x",
      "git log *",
      "git show HEAD?",
      "git show HEAD[1]",
      "git diff ~/x",
    ]) assert.equal(bash(command).ok, false, command);
  });

  test("laisse passer les verbes connus de gh et de git", () => {
    for (const command of [
      "gh issue list", "gh pr diff 9", "gh pr checks 9", "gh repo view", "gh search issues foo", "gh run view 5", "gh pr comment 614 --repo BOBL-tech/mirrorlab --body hi",
      "git diff --cached", "git diff --no-ext-diff", "git log --oneline -5", "git show HEAD",
    ]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("la commande de parking : seulement sur la carte", () => {
    // Entre apostrophes, comme le crochet de parking les écrit : sous Windows, les `\` du chemin ne sont lus littéralement que là.
    const launch = `'${process.execPath}' '${join(import.meta.dirname, "../../../src/second/parking.ts")}'`;
    for (const command of [`${launch} park other/repo#7 --who a --what b --until 2027-01-01`, `${launch} unpark BOBL-tech/mirrorlab#7`, `${launch} park BOBL-tech/mirrorlab#6140`, `${launch} unpark`, `${launch} context BOBL-tech/mirrorlab`]) {
      assert.equal(bash(command).ok, false, command);
    }
    for (const command of [`${launch} park BOBL-tech/mirrorlab#614 --who a --what b --until 2027-01-01`, `${launch} unpark BOBL-tech/mirrorlab#614`]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("laisse tout lire", () => {
    for (const command of [
      "gh issue view 7 --comments",
      "gh issue view 614 --repo other/repo",
      "gh issue list --search 'close'",
      "gh pr view 9",
      "gh api repos/BOBL-tech/mirrorlab/issues/7/comments",
      "gh api graphql -f query=viewer",
      "git -C /tmp status",
      "git log --oneline",
      "gh pr view 9 --repo other/repo --comments",
    ]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("refuse de pousser et de changer le code", () => {
    for (const command of ["git push", "git push origin main", "git -C /x push", "git commit -am x", "git checkout -b x", "git reset --hard", "cd x && git push --force"]) {
      assert.equal(bash(command).ok, false, command);
    }
  });

  test("accepte un commentaire de plusieurs lignes entre apostrophes, avec ?, **, un lien, & et $", () => {
    const text = "Is this ready?\n\n**Decision**: see [the link](https://x.y/z?a=1&b=2) — cost $5 & more; `code` | {a} *";
    assert.deepEqual(bash(`gh issue comment 614 --repo BOBL-tech/mirrorlab --body '${text}'`), { ok: true });
    assert.deepEqual(bash(`gh issue comment 614 --body '${text}' --repo BOBL-tech/mirrorlab`), { ok: true });
  });

  test("refuse les mêmes caractères hors des apostrophes ou entre guillemets doubles", () => {
    for (const command of [
      "gh issue comment 614 --body ready?",
      "gh issue comment 614 --body **x**",
      "gh issue comment 614 --body [l](u)",
      "gh issue comment 614 --body a&b",
      "gh issue comment 614 --body $HOME",
      "gh issue comment 614 --body \"ready? **x** [l](u) a&b\"",
      "gh issue comment 614 --body \"cost $5\"",
      "gh issue comment 614 --body \"a\nb\"",
      "gh issue comment 614 --body 'ok' && gh issue close 7",
      "gh issue comment 614 --body 'ok'; gh issue close 7",
      "gh issue comment 614 --body 'ok' $(gh issue close 7)",
      "gh issue comment 614 --body \"it's\" ; gh issue close 7",
      "gh issue comment 7 --body 'ok?'",
      "gh issue comment 614 --repo BOBL-tech/mirrorlab --body \"\\\"'$(touch /tmp/x)'\"\\\"",
    ]) assert.equal(bash(command).ok, false, command);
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
    assert.match(ROLE, /text of a comment between apostrophes/);
    assert.match(ROLE, /write no code and you merge nothing/);
  });
});
