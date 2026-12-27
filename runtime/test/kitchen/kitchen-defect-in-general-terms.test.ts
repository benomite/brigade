import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { prompts } from "../../src/kitchen/agents.ts";
import { fileKitchenDefect } from "../../src/ticket-store/github/kitchen-defect.ts";
import { brigadeRailGh } from "../support/brigade-rail.ts";

const ROOT = join(import.meta.dirname, "../../..");
const supervisor = prompts().supervisor({ issues: [], running: [], now: Date.UTC(2026, 11, 27), main: "tests: success", parked: [] }).replace(/\s+/g, " ");
const generic = readFileSync(join(ROOT, "CLAUDE.md"), "utf8").replace(/\r\n/g, "\n").match(/^## Brigade's goal: generic\n([\s\S]*?)(?=^## )/m)?.[1]?.replace(/\s+/g, " ") ?? "";

test("a kitchen defect's title names the kitchen's mechanism that failed, never a language, engine, framework, host or project (#6469, 1)", () => {
  assert.match(supervisor, /Son `title` nomme le mécanisme de la cuisine qui a failli \(« a tool that declares a display cannot run for a cook », « a cook fixing a red CI does not get the failed logs »\), jamais un langage, un moteur, un framework, un hébergeur ni un projet\./);
});

test("a kitchen defect's body keeps the facts, the served project and its tools on one `Observed on` line, none for a private project, and what proves the fix wherever the kitchen cooks (#6469, 2, 6)", () => {
  assert.match(supervisor, /Écris dans `body` les faits \(ce que la cuisine a fait, ce qu'elle aurait dû faire, depuis quand\), le projet servi et ses outils sur une seule ligne `Observed on: …` et nulle part ailleurs, et \*\*ce qui prouverait la réparation\*\* sur tout projet que la cuisine sert/);
  assert.match(supervisor, /Si le projet servi est privé, rien de lui .* le `body` n'a pas de ligne `Observed on`\./);
  assert.match(supervisor, /avec l'échec dans `body` et le projet sur sa ligne `Observed on` \(sauf projet privé\)/);
});

test("what proves a kitchen defect's fix is a generic tool or the demonstration project, never one language or engine (#6469, 3)", () => {
  assert.match(supervisor, /un outil générique ou le projet de démonstration \(`docs\/demo-project\.md`\) y suffit, jamais un langage ou un moteur particulier\./);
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
