// #6332 : le but « generic » de Brigade vit dans le CLAUDE.md de ce dépôt, à côté de l'autonomie et de la sécurité ;
// le manager et le pass l'appliquent ici parce que leurs rôles suivent les règles qu'un CLAUDE.md leur adresse, sans la nommer.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { applyAgentActions, parseAgentActions, prompts, type AgentAction } from "../../src/kitchen/agents.ts";
import type { Issue } from "../../src/kitchen/decide.ts";
import type { Gestures } from "../../src/kitchen/gestures.ts";

const RACINE = join(import.meta.dirname, "../../..");
const claude = readFileSync(join(RACINE, "CLAUDE.md"), "utf8").replace(/\r\n/g, "\n");
// Le corps de la section, jusqu'au prochain titre de niveau 2, espaces ramenés à un seul.
const section = (titre: string) => claude.match(new RegExp(`^## ${titre}\\n([\\s\\S]*?)(?=^## )`, "m"))?.[1]?.replace(/\s+/g, " ") ?? "";
const generic = section("Brigade's goal: generic");

test("CLAUDE.md carries the generic goal next to autonomy and security: any project, the seen case only an example (#6332, 1)", () => {
  const titres = [...claude.matchAll(/^## (.*)$/gm)].map((m) => m[1]);
  assert.deepEqual(titres.slice(0, 3), ["Brigade's goal: autonomy", "Brigade's goal: security", "Brigade's goal: generic"]);
  assert.match(generic, /Each ticket and change states Brigade's behaviour for any project, code host, engine, language and machine/);
  assert.match(generic, /the case seen is only an example, in the context/);
});

test("the manager follows the rules a project's CLAUDE.md addresses to it, and this one rewrites a one-case ticket as the general rule (#6332, 2)", () => {
  const manager = prompts().manager({ tickets: ["# #1 T"] });
  assert.match(manager, /Le `CLAUDE\.md` du projet peut adresser des règles au manager : applique-les à chaque ticket avant ton geste\./);
  assert.match(manager, /un seul geste `\{"open": \{"title": "…", "body": "…"\}, "replaces": 125, "reason": "la règle…"\}` : la cuisine ouvre la réécriture, puis seulement ferme le ticket/);
  assert.match(generic, /The manager rewrites a ticket naming one project, language, tool, code host or machine in its title or criteria \(kitchen defects too\) as the general rule before the rail/);
});

// Une cuisine factice : `open` rend le numéro donné ou échoue, chaque geste est noté.
const kitchen = (open: () => Promise<number>) => {
  const done: string[] = [];
  const act = { open: async (title: string) => (done.push(`open ${title}`), open()), close: async (n: number, reason: string) => void done.push(`close #${n} ${reason}`) } as unknown as Gestures;
  const issues = new Map<number, Issue>([[7, { number: 7, title: "Godot tests", labels: [], trusted: true, dependsOn: [] } as unknown as Issue]]);
  return { done, run: (actions: AgentAction[]) => applyAgentActions(actions, { act, issues, log: () => {}, who: "manager" }) };
};
const rewrite = { open: { title: "Any test tool", body: "general rule" }, replaces: 7, reason: "Brigade's goal: generic" };

test("the manager's rewrite opens the new ticket, then closes the old one naming the rule and the new number (#6332, 2)", async () => {
  const { done, run } = kitchen(async () => 42);
  const [action] = parseAgentActions(['```json', JSON.stringify({ actions: [rewrite] }), '```'].join("\n"));
  assert.deepEqual([...(await run([action as AgentAction]))], [7]);
  assert.deepEqual(done, ["open Any test tool", "close #7 The kitchen's manager: Replaced by #42: Brigade's goal: generic"]);
});

test("a failed, malformed or third rewrite, or one of an unknown ticket, leaves the old ticket open (#6332, 2)", async () => {
  const failed = kitchen(async () => { throw new Error("HTTP 422"); });
  await failed.run([rewrite]);
  assert.deepEqual(failed.done, ["open Any test tool"], "the open failed: the old ticket must stay open, nothing may close it");
  const other = kitchen(async () => 42);
  await other.run([{ ...rewrite, open: { body: "no title" } } as unknown as AgentAction, { ...rewrite, replaces: 99 }]);
  await other.run([{ open: { title: "a", body: "" } }, { open: { title: "b", body: "" } }, rewrite]);
  assert.deepEqual(other.done, ["open a", "open b"], "only a well-formed rewrite of a known ticket, within the two opens of an answer, opens and closes");
});

test("the pass refuses a delivery that breaks a rule a project's CLAUDE.md addresses to it, and this one refuses one-case code, naming the rule (#6332, 3)", () => {
  const pass = prompts().pass({ issue: 1, base: "main", pr: 100, ticket: "# #1 T", description: "Closes #1" });
  assert.ok(pass.includes("- Une règle que le `CLAUDE.md` du projet adresse au pass, que le diff enfreint : ton refus nomme la règle."), pass);
  assert.match(generic, /The pass refuses code or tests recognising one project, language or tool \(names, output\) where a general rule does, and names the rule/);
});

test("no kitchen role carries the generic rule itself: the other projects are served as before (#6332, 4)", () => {
  const dossier = join(RACINE, "agents/kitchen");
  for (const nom of readdirSync(dossier).filter((n) => n.endsWith(".md"))) {
    const role = readFileSync(join(dossier, nom), "utf8");
    // Le rôle ne connaît que le crochet générique (« les règles que le CLAUDE.md du projet adresse ») : jamais la règle ni son titre.
    assert.doesNotMatch(role, /goal: generic|but « generic »|any project|n'importe quel projet|un seul projet, langage|one project, language/i, `${nom} carries the generic rule: it belongs to Brigade's CLAUDE.md, not to every project's roles`);
  }
});
