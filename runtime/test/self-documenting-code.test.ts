import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { prompts } from "../src/kitchen/agents.ts";

const ROOT = join(import.meta.dirname, "../..");
const PROMPTS = join(ROOT, "agents/kitchen");
const RULE_FILE = "self-documenting-code.md";
const rule = readFileSync(join(PROMPTS, RULE_FILE), "utf8");
const cook = { issue: 4, base: "main", worktree: "/wt", ticket: "the ticket", pr: 0, previous: "" };
const pass = { issue: 4, base: "main", pr: 9, ticket: "the ticket", description: "the report" };

test("the cook is told, on any project, no comments, no commented-out code, names that say what things do, reuse, and deletion of dead or outdated code (#6449, 1)", () => {
  for (const said of [
    "**Aucun commentaire.** Un commentaire nécessaire veut dire qu'il manque un nom, un type ou un découpage",
    "**Jamais de code commenté**",
    "**Des noms qui disent ce que les choses font.**",
    "**Un usage semblable à un usage existant réutilise ce dernier**, jamais une deuxième implémentation.",
    "**Le code mort ou périmé est supprimé**",
  ]) assert.ok(rule.includes(said), `${RULE_FILE} must say: ${said}`);
  for (const design of ["auto", "chef"] as const) assert.ok(prompts({ dir: PROMPTS, design: () => design }).cook(cook).includes(rule), `${design}: the cook's prompt must carry ${RULE_FILE} as it is`);
});

test("the pass sends back a comment, commented-out code, an unreached export or a second implementation, naming the place (#6449, 2)", () => {
  const text = prompts({ dir: PROMPTS }).pass(pass);
  assert.ok(text.includes(rule), `the pass's prompt must carry ${RULE_FILE} as it is`);
  assert.ok(text.includes("- Un écart à la façon de coder de la cuisine, donnée plus bas : ton refus nomme l'endroit (`fichier:ligne`)."), "pass.md must list the rule's breaches among its refusals");
  assert.ok(rule.includes("Le pass renvoie une livraison qui ajoute un commentaire, du code commenté, un export que rien n'atteint ou une deuxième implémentation d'un usage existant, en nommant l'endroit (`fichier:ligne`)."));
  assert.ok(text.includes("Hors ces écarts, tu ne refuses jamais pour le style"), "pass.md's ban on style refusals must leave out the four breaches");
  assert.ok(text.indexOf("## Ta réponse") < text.indexOf(rule), "the rule is the one given further down, after pass.md");
});

test("the closer's pass deletes dead and outdated code, as the rule tells (#6449, 3)", () => {
  assert.ok(rule.includes("Le passage de fermeture supprime le code mort et périmé qu'il trouve."));
  assert.match(readFileSync(join(ROOT, "runtime/src/closing/closer.ts"), "utf8"), /deleting dead and outdated code[\s\S]*Outdated code met in the files below[^\n]*as the kitchen's way of coding says, unless the project's written conventions say otherwise/);
});

test("a project's own written conventions take precedence over the rule (#6449, 4)", () => {
  assert.ok(rule.includes("**Les conventions écrites du projet priment** (son `CLAUDE.md`, sa fiche du projet) : là où elles disent autrement, la cuisine suit le projet."));
});

test("the rule is written once, a fragment of the kitchen's agents, and the README says it (#6449, 5)", () => {
  const agents = JSON.parse(readFileSync(join(ROOT, "agents/kitchen-agents.json"), "utf8")) as { fragments: string[] };
  assert.ok(agents.fragments.includes(`agents/kitchen/${RULE_FILE}`), `${RULE_FILE} must be listed in agents/kitchen-agents.json's fragments`);
  const elsewhere = readdirSync(PROMPTS).filter((file) => file !== RULE_FILE && readFileSync(join(PROMPTS, file), "utf8").includes("Aucun commentaire"));
  assert.deepEqual(elsewhere, [], `the rule lives in ${RULE_FILE} only: point to it instead of copying it`);
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  assert.match(readme, /## How the kitchen writes code\n\nOn every project, the code a cook writes is its own documentation/);
  assert.ok(readme.includes(`[\`agents/kitchen/${RULE_FILE}\`](agents/kitchen/${RULE_FILE})`), "the README names the one text of the rule");
});

test("the rule holds for any language and any code host: it names none (#6449, 6)", () => {
  assert.ok(rule.includes("pour tout projet, dans tout langage et chez tout hébergeur de code"));
  const named = ["TypeScript", "JavaScript", "Python", "Godot", "GDScript", "Rust", "Java", "npm", "node", "GitHub", "GitLab", "eslint", "JSDoc", "//", "/*", "#!"].filter((word) => new RegExp(`(^|[^\\w])${word.replace(/[/*!#]/g, "\\$&")}([^\\w]|$)`, "i").test(rule));
  assert.deepEqual(named, [], "the rule must name no language, tool or code host");
});
