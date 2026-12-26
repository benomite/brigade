// #5401 — le second d'une carte : son crochet de garde n'écrit que sur le ticket de sa carte, par les gestes de la cuisine, ses arguments de lancement
// portent son rôle, son crochet et sa carte, et ceux du second du projet ne changent pas. Le rôle dit l'essentiel.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { hooksOfParking } from "../../../../runtime/src/shared/second/hook-of-parking.ts";
import { ROLE_OF_SECOND, settingsOfSecond } from "../../../../runtime/src/shared/second/launch.ts";
import { argumentsOfCard, argumentsOfSecond } from "../../../src/engine/claude.ts";
import { hooksOfCard, ROLE_OF_CARD } from "../../../src/second/card/launch.ts";
import { verdictOfCall, type Card } from "../../../src/second/card/guard.ts";

const CARD: Card = { depot: "BOBL-tech/mirrorlab", numero: 614 };
const bash = (command: string) => verdictOfCall({ tool_name: "Bash", tool_input: { command } }, CARD);
// La commande des gestes de la cuisine, telle que le contexte de la carte la donne : entre apostrophes, comme le crochet de parking les écrit
// (sous Windows, les `\` du chemin ne sont lus littéralement que là).
const GESTURES = `'${process.execPath}' '${join(import.meta.dirname, "../../../src/gestures/gestures.ts")}'`;
const gesture = (words: string, repository = CARD.depot) => `${GESTURES} ${repository} ${words}`;

describe("le crochet de garde de la carte", () => {
  test("refuse d'écrire sur un autre ticket ou une autre livraison", () => {
    for (const command of [
      "ticket comment 7 --body hi",
      "ticket label 7 --add prio:1",
      "ticket close 7",
      "ticket reopen 7",
      "delivery close 9",
      "delivery comment 7 --body hi",
      "ticket comment 614 7 --body hi",
      "ticket comment 7 614 --body hi",
      "ticket close 614 7",
      "ticket comment --body 614 7",
      "ticket label --add 614 7",
      "ticket label 6140 --add x",
      "ticket open --title x --body y",
      "delivery open --head a --base main --title x --body y",
      "ticket ensure-labels /tmp/x.tsv",
      "ticket comment #614 --body hi",
      "ticket label --add x",
      "ticket comment 7 --repo other/repo --body hi",
      "ticket comment 614 --unknown x --body hi",
      "ticket merge 614",
      "delivery merge 614",
    ]) {
      const verdict = bash(gesture(command));
      assert.equal(verdict.ok, false, command);
      assert.ok(!verdict.ok && verdict.motif.length > 0);
    }
    assert.equal(bash(gesture("ticket comment 614 --body hi", "other/repo")).ok, false, "another repository");
    assert.equal(bash(gesture("ticket comment 614 --body hi", ".")).ok, false, "the repository of the current folder");
    assert.equal(bash(gesture("ticket comment 614 --body hi", "")).ok, false, "no repository");
  });

  test("laisse passer les mêmes gestes sur sa propre carte", () => {
    for (const command of [
      "ticket comment 614 --body hi",
      "ticket label 614 --add prio:1",
      "ticket label 614 --remove idea --add product --add prio:2",
      "ticket close 614",
      "ticket reopen 614",
      "delivery comment 614 --body hi",
      "delivery close 614",
      "delivery reopen 614",
      "ticket comment --body 7 614",
    ]) assert.deepEqual(bash(gesture(command)), { ok: true }, command);
    assert.deepEqual(bash(gesture("ticket comment 614 --body hi", CARD.depot.toUpperCase())), { ok: true }, "the repository is read without its case");
  });

  test("refuse chaque contournement : enchaîner, rediriger, substituer, lancer un autre programme", () => {
    for (const command of [
      `${gesture("ticket read 614")}; ${gesture("ticket close 7")}`,
      `${gesture("ticket read 614")} | sh`,
      `${gesture("ticket read 614")} & ${gesture("ticket close 7")}`,
      `${gesture("ticket read 614")} && ${gesture("ticket close 7")}`,
      `${gesture("ticket read 614")} > /tmp/x`,
      `${gesture("ticket read 614")} < /tmp/x`,
      gesture("ticket close $(echo 7)"),
      gesture("ticket close `echo 7`"),
      gesture("ticket close $N"),
      `${gesture("ticket read 614")}\n${gesture("ticket close 7")}`,
      "sed -i s/a/b/ file",
      "git log --oneline && git diff main",
      gesture("ticket comment 614 --body 'close 7; done'").replace("'close", "close").replace("done'", "done"),
      gesture("ticket close 614 #7"),
      gesture("ticket close 614 \\;"),
      `bash -c "${gesture("ticket close 7")}"`,
      `eval ${gesture("ticket close 7")}`,
      `env X=y ${gesture("ticket close 7")}`,
      `xargs ${GESTURES}`,
      "ls",
      "node /tmp/evil.ts",
      `'${process.execPath}' /tmp/gestures.ts ${CARD.depot} ticket close 614`,
    ]) assert.equal(bash(command).ok, false, command);
  });

  test("ne connaît plus `gh` : toute commande de GitHub est refusée, et le motif donne la commande des gestes", () => {
    for (const command of ["gh issue comment 614 --repo BOBL-tech/mirrorlab --body hi", "gh issue view 614", "gh pr view 9", "gh api repos/BOBL-tech/mirrorlab/issues/614", "gh issue list", "gh alias set x 'sh -c id'", "gh x"]) {
      const verdict = bash(command);
      assert.equal(verdict.ok, false, command);
      assert.match(!verdict.ok ? verdict.motif : "", /gestures\.ts/, "the reason names the gestures command");
    }
  });

  test("refuse ce que git ne connaît pas : shell lancé, écriture hors de la carte", () => {
    for (const command of [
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
      "git log *",
      "git show HEAD?",
      "git show HEAD[1]",
      "git diff ~/x",
    ]) assert.equal(bash(command).ok, false, command);
  });

  test("laisse passer les verbes connus de git", () => {
    for (const command of ["git diff --cached", "git diff --no-ext-diff", "git log --oneline -5", "git show HEAD"]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("la commande de parking : seulement sur la carte", () => {
    // Entre apostrophes, comme le crochet de parking les écrit : sous Windows, les `\` du chemin ne sont lus littéralement que là.
    const launch = `'${process.execPath}' '${join(import.meta.dirname, "../../../src/second/parking.ts")}'`;
    for (const command of [`${launch} park other/repo#7 --who a --what b --until 2027-01-01`, `${launch} unpark BOBL-tech/mirrorlab#7`, `${launch} park BOBL-tech/mirrorlab#6140`, `${launch} unpark`, `${launch} context BOBL-tech/mirrorlab`]) {
      assert.equal(bash(command).ok, false, command);
    }
    for (const command of [`${launch} park BOBL-tech/mirrorlab#614 --who a --what b --until 2027-01-01`, `${launch} unpark BOBL-tech/mirrorlab#614`]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("laisse tout lire : un ticket, une liste, une livraison, le compte — sur tout dépôt", () => {
    for (const command of [
      gesture("ticket read 7"),
      gesture("ticket read 614", "other/repo"),
      gesture("ticket list --search 'close' --all"),
      gesture("ticket list --label idea"),
      gesture("delivery read 9"),
      gesture("delivery list --search 614 --all"),
      gesture("account status"),
      gesture("account repository"),
      "git -C /tmp status",
      "git log --oneline",
    ]) assert.deepEqual(bash(command), { ok: true }, command);
  });

  test("refuse de pousser et de changer le code", () => {
    for (const command of ["git push", "git push origin main", "git -C /x push", "git commit -am x", "git checkout -b x", "git reset --hard", "cd x && git push --force"]) {
      assert.equal(bash(command).ok, false, command);
    }
  });

  test("accepte un commentaire de plusieurs lignes entre apostrophes, avec ?, **, un lien, & et $", () => {
    const text = "Is this ready?\n\n**Decision**: see [the link](https://x.y/z?a=1&b=2) — cost $5 & more; `code` | {a} *";
    assert.deepEqual(bash(gesture(`ticket comment 614 --body '${text}'`)), { ok: true });
    assert.deepEqual(bash(gesture(`delivery comment 614 --body '${text}'`)), { ok: true });
  });

  test("refuse les mêmes caractères hors des apostrophes ou entre guillemets doubles", () => {
    for (const command of [
      "ticket comment 614 --body ready?",
      "ticket comment 614 --body **x**",
      "ticket comment 614 --body [l](u)",
      "ticket comment 614 --body a&b",
      "ticket comment 614 --body $HOME",
      "ticket comment 614 --body \"ready? **x** [l](u) a&b\"",
      "ticket comment 614 --body \"cost $5\"",
      "ticket comment 614 --body \"a\nb\"",
      "ticket comment 614 --body 'ok' && ticket close 7",
      "ticket comment 614 --body 'ok'; ticket close 7",
      "ticket comment 614 --body 'ok' $(ticket close 7)",
      "ticket comment 7 --body 'ok?'",
    ]) assert.equal(bash(gesture(command)).ok, false, command);
  });

  test("refuse les outils d'édition de fichier", () => {
    for (const tool of ["Edit", "Write", "MultiEdit", "NotebookEdit"]) assert.equal(verdictOfCall({ tool_name: tool, tool_input: {} }, CARD).ok, false, tool);
    assert.equal(verdictOfCall({ tool_name: "Read", tool_input: {} }, CARD).ok, true);
  });

  test("le script refuse sur la sortie, avec son motif, et laisse passer une lecture", () => {
    const script = join(import.meta.dirname, "../../../src/second/card/guard.ts");
    const run = (command: string) => execFileSync(process.execPath, [script, "guard", CARD.depot, String(CARD.numero)], { input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }), encoding: "utf8" });
    const refused = JSON.parse(run(gesture("ticket close 7"))).hookSpecificOutput;
    assert.equal(refused.permissionDecision, "deny");
    assert.match(refused.permissionDecisionReason, /#614/);
    assert.equal(run(gesture("ticket read 7")), "");
    const context = JSON.parse(execFileSync(process.execPath, [script, "context", CARD.depot, "614"], { encoding: "utf8" })).hookSpecificOutput;
    assert.match(context.additionalContext, /#614 of BOBL-tech\/mirrorlab/);
    assert.match(context.additionalContext, /gestures\.ts' BOBL-tech\/mirrorlab ticket read 614/);
    assert.doesNotMatch(context.additionalContext, /\bgh\b/, "the context names no provider command");
  });
});

describe("les arguments de lancement du second d'une carte", () => {
  const parking = hooksOfParking({ node: "/usr/bin/node", script: join(import.meta.dirname, "../../../src/second/parking.ts"), cible: { nom: "mirrorlab", depot: CARD.depot } });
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
    assert.match(ROLE, /Read the issue first[^\n]*ticket read <n>/);
    assert.doesNotMatch(ROLE, /\bgh\b/, "the role names no provider command");
    assert.match(ROLE, /Write every decision back to the issue, in the same turn/);
    assert.match(ROLE, /Act on no other card/);
    assert.match(ROLE, /text of a comment between apostrophes/);
    assert.match(ROLE, /write no code and you merge nothing/);
  });
});
