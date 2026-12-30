// Code broken on purpose only where a fault would be serious, and never a refusal for a missing proof alone (#5040).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { prompts } from "../src/kitchen/agents.ts";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const SERIOUS = "du code qui décide d'une fusion, d'une approbation ou de la sécurité, ou qui pourrait perdre du travail ou des données";

test("the cook still tests every criterion, breaks the code on purpose only for serious code or when its ticket asks, and reports short (#5040, 1)", () => {
  const cook = prompts().cook({ issue: 1, base: "main", worktree: "/wt", ticket: "# #1 T", pr: 0, previous: "" });
  assert.match(cook, /Chaque critère d'acceptation a son test, écrit par toi dans la même livraison/);
  assert.ok(cook.includes(`- Casse le code exprès pour voir son test rougir, et dis-le, seulement pour ${SERIOUS} ; ailleurs, seulement si ton ticket le demande.`), cook);
  assert.match(cook, /Termine par un compte rendu court/);
  const again = prompts().cook({ issue: 1, base: "main", worktree: "/wt", ticket: "# #1 T", pr: 100, previous: "````\nR\n````" });
  assert.match(again, /un seul compte rendu court et complet/);
  assert.match(again, /tests cassés exprès là où le code est grave/);
});

test("the pass checks a criterion itself before refusing for a missing proof, and still refuses real faults (#5040, 2)", () => {
  const pass = prompts().pass({ issue: 1, base: "main", pr: 100, ticket: "# #1 T", description: "Closes #1" });
  assert.match(pass, /Une preuve absente du compte rendu ne suffit jamais à refuser : vérifie d'abord le critère toi-même, par le code, les tests et la CI verte\./);
  assert.ok(pass.includes(`Sauf pour ${SERIOUS} : sans son test cassé exprès dans le compte rendu, tu refuses si tu ne peux pas le vérifier toi-même.`), pass);
  for (const fault of [
    "- Un critère d'acceptation du ticket que le diff ne tient pas, ou tient de travers.",
    "- Un bug, un cas d'erreur avalé, une régression visible dans le diff.",
    "- Un test qui ne prouve pas ce qu'il prétend, ou un critère important que personne ne peut vérifier.",
    "- Du code neuf que rien n'appelle depuis le point d'entrée du produit.",
    "- Une faille de sécurité : un secret écrit en clair, un texte non fiable passé à un agent, une nouvelle sortie réseau.",
  ]) assert.ok(pass.includes(fault), fault);
  assert.match(pass, /Hors ces écarts, tu ne refuses jamais pour le style, le nommage, la forme des tests, la forme du compte rendu/);
});

test("the instructions stay about the same length, and the runtime doc says the same (#5040, 3)", () => {
  // 1,108 words before #5040 (cook.md 529, cook-again.md 149, pass.md 430): at most a tenth more; #5460 adds one rule each to cook.md and pass.md; #4052 one to cook.md (its plan on its card); #6010 one to cook.md (FILE: lines); #6137 one to cook.md (the CI checks before delivering); #6316 one to cook.md (a check the station cannot run is not a STUCK); #6332 one to pass.md (a rule the project's CLAUDE.md addresses to the pass); #6359 one to pass.md (no refusal over kitchen-written or unproducible description text); #6443 one to cook.md (the entry points and the interfaces first); #6449 one to pass.md (the kitchen's way of coding); #6480 one to pass.md (the TRIFECTA line); #6546 one to pass.md (the diagram and its question); #6548 one to pass.md (the diagram of a named leg); #6600 one to pass.md (the file-coverage rule of the diagram); #6651 rewrites the diagram's rules in no more words.
  const total = ["cook.md", "cook-again.md", "pass.md"].reduce((sum, name) => sum + words(read(`agents/kitchen/${name}`)), 0);
  assert.ok(total <= 1990, `${total} words`);
  const doc = read("docs/runtime/README.md").replace(/\s+/g, " ");
  assert.match(doc, /the cook breaks the code on purpose, and says so in its short report, only for code that decides a merge, an approval or security, or that could lose work or data; elsewhere, only when its ticket asks \(#5040\)/);
  assert.match(doc, /A proof missing from the report is never enough for the pass to refuse: it first checks the criterion from the code, the tests and the green CI/);
  assert.match(doc, /and that serious code's missing proof when it cannot check it itself/);
});

test("the pass does not refuse a `Part of #N` PR for the points it leaves (#5460)", () => {
  const pass = read("agents/kitchen/pass.md");
  assert.match(pass, /`Part of #N`/);
  assert.match(pass, /ces points ne sont pas une raison de refuser/);
});

test("the pass never refuses over description text the kitchen writes or the cook cannot produce (#6359)", () => {
  const pass = read("agents/kitchen/pass.md").replace(/\s+/g, " ");
  assert.match(pass, /Tu ne refuses jamais pour un texte de la description que la cuisine écrit elle-même \(`Part of #N`, `Closes #N`\) ni pour une preuve que le cook ne peut pas produire/);
  assert.match(pass, /ni accès au log d'un job vert, et ne peut pas changer la description/);
});

test("the cook's instructions have it run the CI checks that cover its files before delivering, and name those it could not run (#6137)", () => {
  const cook = read("agents/kitchen/cook.md").replace(/\s+/g, " ");
  assert.match(cook, /lis les workflows de CI du projet .*filtres de chemins couvrent tes fichiers changés.*`working-directory`/);
  assert.match(cook, /Corrige tout rouge avant de livrer ; si aucun job ne couvre tes fichiers, ne lance rien de plus/);
  assert.match(cook, /autre OS, `services:`\/`container:`.*ne bloquent pas : nomme-les « non joués »\. Ton compte rendu liste les checks joués et les non joués/);
});

test("the pass's diagram of a named trifecta leg shows the agent, its data, its text and its ways out, marks the reopened leg and asks whether it may open (#6548)", () => {
  const pass = read("agents/kitchen/pass.md").replace(/\s+/g, " ");
  assert.match(pass, /Si ton `TRIFECTA:` nomme une jambe, le schéma est celui de cette jambe : avant et après, l'agent, les données privées qu'il atteint, le texte \(fiable ou non\) qui l'atteint et ses sorties/);
  assert.match(pass, /la partie de la jambe que la livraison rouvre porte `change`\. La question demande si cette jambe peut s'ouvrir/);
  const doc = read("docs/reglages.md").replace(/\s+/g, " ");
  assert.match(doc, /When the pass names a leg on its `TRIFECTA:` line, the diagram is that leg's: before and after, the agent, the private data it reaches, the text that reaches it/);
  assert.match(doc, /its one question asks whether that leg may open/);
});

test("the pass draws at most six parts, the same before and after, named for the chef and never by a file, and one plain question with its recommended answer and why first (#6651)", () => {
  const pass = read("agents/kitchen/pass.md").replace(/\s+/g, " ");
  assert.match(pass, /"question": \{"text", "recommended", "why", "others"\}/);
  assert.match(pass, /Six parties au plus en tout, les mêmes avant et après : seule une partie `removed` \(avant\) ou `added` \(après\) diffère/);
  assert.match(pass, /se nomme par son rôle pour le chef \(qui, quelles données, quelle sortie\), jamais par un fichier/);
  assert.match(pass, /Une question d'une phrase simple ; `recommended` est ta réponse, `why` sa raison en une ligne, `others` les autres/);
  assert.match(pass, /La cuisine écarte, sans refuser la livraison, un schéma dont une partie porte un nom de fichier/);
  assert.doesNotMatch(pass, /20 fichiers au plus/);
});
