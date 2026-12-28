import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { applyAgentActions, prompts, type AgentAction } from "../../src/kitchen/agents.ts";
import type { Gestures } from "../../src/kitchen/gestures.ts";
import { fileKitchenDefect } from "../../src/ticket-store/github/kitchen-defect.ts";
import { brigadeRailGh } from "../support/brigade-rail.ts";

const ROOT = join(import.meta.dirname, "../../..");
const supervisor = prompts().supervisor({ issues: [], running: [], now: Date.UTC(2026, 11, 27), main: "tests: success", parked: [] }).replace(/\s+/g, " ");
const generic = readFileSync(join(ROOT, "CLAUDE.md"), "utf8").replace(/\r\n/g, "\n").match(/^## Brigade's goal: generic\n([\s\S]*?)(?=^## )/m)?.[1]?.replace(/\s+/g, " ") ?? "";

test("a kitchen defect's title names the kitchen's mechanism that failed, never a language, engine, framework, host or project (#6469, 1)", () => {
  assert.match(supervisor, /Son `title` nomme le mécanisme de la cuisine qui a failli \(« a tool that declares a display cannot run for a cook », « a cook fixing a red CI does not get the failed logs »\), jamais un langage, un moteur, un framework, un hébergeur ni un projet\./);
});

test("a kitchen defect's body keeps the facts, its proof and what was observed go in their own fields, and the kitchen writes the `Observed on` line, none for a private project (#6469, 2, 6; #6496, 1)", () => {
  assert.match(supervisor, /Écris dans `body` les faits \(ce que la cuisine a fait, ce qu'elle aurait dû faire, depuis quand\), dans `proof` \*\*ce qui prouverait la réparation\*\* sur tout projet que la cuisine sert/);
  assert.match(supervisor, /dans `observed` les seuls noms du projet servi, de ses outils et de ses langages[^.]*: la cuisine en écrit la ligne `Observed on: …`\./);
  assert.match(supervisor, /Si le projet servi est privé, rien de lui .* donne quand même `observed`, la cuisine s'en sert pour refuser un titre et n'écrit pas de ligne `Observed on`\./);
  assert.match(supervisor, /avec l'échec dans `body` et le projet dans `observed`/);
  assert.match(supervisor, /"kitchen": \{"title": "…", "body": "…", "proof": "…", "observed": "…"\}/);
});

test("what proves a kitchen defect's fix is a generic tool or the demonstration project, never one language or engine (#6469, 3)", () => {
  assert.match(supervisor, /un outil générique ou le projet de démonstration \(`docs\/demo-project\.md`\) y suffit, jamais un langage ou un moteur particulier,/);
  assert.ok(existsSync(join(ROOT, "docs/demo-project.md")), "the role points at the demonstration project's page: keep the path in agents/kitchen/supervisor.md in step with it");
});

test("a defect whose cause an earlier one names, even after a project, is added to it: the supervisor gives its number (#6469, 4)", () => {
  assert.match(supervisor, /si un ticket, ouvert ou fermé, décrit la même cause \(même s'il revient, « again », « regression of #N », même si son titre nomme le projet, le langage ou le moteur où elle a été vue\), donne son numéro dans `defect` et ne change pas son `title`/);
});

test("a general defect given the number of an earlier one named after a project goes on that one, reopened, never filed again (#6469, 4)", async () => {
  const rail = brigadeRailGh();
  const earlier = await fileKitchenDefect(rail.gh, { title: "A cook fixing a red PR CI on a Godot project gets no failing log", body: "first seen" }, "");
  assert.equal(earlier, "kitchen defect filed as benomite/brigade#100");
  rail.close(100, "2026-12-24T13:25:45Z");
  const general = { title: "A cook fixing a red CI does not get the failed logs", body: "Observed on: o/r", defect: 100 };
  assert.equal(await fileKitchenDefect(rail.gh, general, "The kitchen's supervisor: "), "kitchen defect already filed, reopened benomite/brigade#100");
  assert.deepEqual(rail.tickets.map((one) => [one.number, one.title, one.closed]), [[100, "A cook fixing a red PR CI on a Godot project gets no failing log", false]]);
  assert.deepEqual(rail.tickets[0]?.comments, ["The kitchen's supervisor: Seen again, so reopened.\n\nObserved on: o/r"]);
});

test("a kitchen defect's repair adds no code, name or test of the observed project's language or engine, and the pass refuses one that does (#6469, 5)", () => {
  assert.match(generic, /Each ticket and change states Brigade's behaviour for any project, code host, engine, language and machine/);
  assert.match(generic, /The pass refuses code or tests recognising one project, language or tool \(names, output\) where a general rule does, and names the rule\./);
  const pass = prompts().pass({ issue: 1, base: "main", pr: 100, ticket: "# #1 T", description: "Closes #1" });
  assert.ok(pass.includes("- Une règle que le `CLAUDE.md` du projet adresse au pass, que le diff enfreint : ton refus nomme la règle."), "the pass applies the rules Brigade's CLAUDE.md addresses to it");
});

const OBSERVED = "acme/orrery, Zephyrine 3, Quillscript";
async function superviseOnAMadeUpProject(defects: AgentAction[], options: { private?: boolean } = {}) {
  const rail = brigadeRailGh(options), lines: string[] = [], refused: string[] = [];
  await applyAgentActions(defects, { act: {} as Gestures, issues: new Map(), log: (line) => lines.push(line), who: "supervisor", gh: rail.gh, repo: "acme/orrery", refuseDefect: (why) => refused.push(why) });
  return { tickets: rail.tickets, lines, refused };
}

test("the kitchen refuses a defect whose title or proof names what it was observed on, tells the supervisor why, and files the one that names the mechanism with its `Observed on` line (#6496, 2, 3, 4)", async () => {
  const mechanism = { title: "A tool that declares a display cannot run for a cook", body: "The cook's capture ran without a display.", proof: "the demonstration project's capture draws its screens in a cook's worktree", observed: OBSERVED };
  const named = await superviseOnAMadeUpProject([{ kitchen: { ...mechanism, title: "A cook cannot run Zephyrine with a display" } }, { kitchen: { ...mechanism, proof: "a Quillscript test passes" } }]);
  assert.deepEqual(named.tickets, []);
  assert.deepEqual(named.refused, [
    "« A cook cannot run Zephyrine with a display » : son titre ou ce qui prouverait sa réparation nomme « zephyrine », de là où il a été observé : réécris le titre comme le mécanisme de la cuisine qui a failli, et la preuve pour tout projet",
    "« A tool that declares a display cannot run for a cook » : son titre ou ce qui prouverait sa réparation nomme « quillscript », de là où il a été observé : réécris le titre comme le mécanisme de la cuisine qui a failli, et la preuve pour tout projet",
  ]);
  assert.ok(named.lines.every((line) => line.startsWith("supervisor: kitchen defect refused — ")), named.lines.join("\n"));
  const filed = await superviseOnAMadeUpProject([{ kitchen: mechanism }]);
  assert.deepEqual([filed.refused, filed.lines], [[], ["supervisor: kitchen defect filed as benomite/brigade#100"]]);
  assert.deepEqual(filed.tickets.map((one) => [one.title, one.body]), [[mechanism.title, `${mechanism.body}\n\nWhat would prove the repair: ${mechanism.proof}\n\nObserved on: ${OBSERVED}\n\nFiled by the kitchen's supervisor.`]]);
});

test("a defect observed on a private project is filed with no `Observed on` line, and one without what was observed is refused (#6496, 1)", async () => {
  const mechanism = { title: "A tool that declares a display cannot run for a cook", body: "facts", proof: "the demonstration project's capture draws its screens", observed: OBSERVED };
  const hidden = await superviseOnAMadeUpProject([{ kitchen: mechanism }], { private: true });
  assert.deepEqual(hidden.tickets.map((one) => one.body), [`facts\n\nWhat would prove the repair: ${mechanism.proof}\n\nFiled by the kitchen's supervisor.`]);
  const unobserved = await superviseOnAMadeUpProject([{ kitchen: { ...mechanism, observed: " " } }]);
  assert.deepEqual([unobserved.tickets, unobserved.refused], [[], [`« ${mechanism.title} » : il lui manque \`title\`, \`body\`, \`proof\` ou \`observed\``]]);
});

test("the supervisor's next prompt says which defects the kitchen refused and why (#6496, 2)", () => {
  const told = prompts().supervisor({ issues: [], running: [], now: 0, main: "", parked: [], refusedDefects: ["« A cook cannot run Zephyrine » : why"] });
  assert.match(told, /# Tes défauts de la cuisine que la cuisine a refusé de déposer, et pourquoi \(redonne-les corrigés\)\n\n« A cook cannot run Zephyrine » : why\n/);
});
