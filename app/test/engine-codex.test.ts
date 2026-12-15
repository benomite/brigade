// #5863 — Le second, la session de préparation et les conversations des cartes tournent sur Codex quand la station le dit : leurs lignes
// de commande sont celles de Codex, jamais `claude`, et un tour de carte reprend sa propre session.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { openCardConversations, type Run } from "../src/card-conversations.ts";
import * as codex from "../src/engine/codex.ts";
import { CLAUDE, CODEX, engineOfSettings } from "../src/engine/index.ts";
import { openTerminals } from "../src/terminals.ts";

const turn = (session: string, text: string): Run => ({ code: 0, sortie: [{ type: "thread.started", thread_id: session }, { type: "item.completed", item: { type: "agent_message", text } }, { type: "turn.completed", usage: {} }].map((e) => JSON.stringify(e)).join("\n") });
const card = (numero: number) => ({ depot: "o/r", numero, dossier: "/p" });
const settings = (engine: string) => {
  const file = join(mkdtempSync(join(tmpdir(), "engine-")), "station-reglages.json");
  writeFileSync(file, JSON.stringify({ engine }));
  return file;
};

describe("le moteur de la station", () => {
  test("Codex quand la station le dit ; Claude sinon", () => {
    assert.equal(engineOfSettings(settings("codex")), CODEX);
    assert.equal(engineOfSettings(settings("claude-subscription")), CLAUDE);
    assert.equal(engineOfSettings(join(tmpdir(), "absent-5863.json")), CLAUDE);
    assert.equal(engineOfSettings(undefined), CLAUDE);
  });
});

describe("les lignes de commande de Codex", () => {
  test("le programme est codex, ou BRIGADE_CODEX_BIN", () => {
    assert.equal(codex.engineBinary({}), "codex");
    assert.equal(codex.engineBinary({ BRIGADE_CODEX_BIN: "/x/codex" }), "/x/codex");
    assert.equal(codex.launchOfSecond("/p", ["a"]).command, "codex");
  });

  test("le second : le rôle est ses instructions, la reprise reprend le fil du dossier, ses crochets passent par -c", () => {
    const hooks = { Stop: [{ hooks: [{ type: "command" as const, command: "x" }] }] };
    const fresh = codex.argumentsOfSecond({ reprise: false, reglages: { hooks } });
    assert.ok(fresh.some((one) => one.startsWith("model_instructions_file=")));
    assert.ok(fresh.includes("features.codex_hooks=true") && !fresh.includes("features.codex_hooks=false"));
    assert.ok(fresh.some((one) => one.startsWith("hooks=")));
    assert.ok(!fresh.includes("resume") && !fresh.includes("--settings") && !fresh.includes("--continue"));
    assert.deepEqual(codex.argumentsOfSecond({ reprise: true, reglages: {} }).slice(0, 2), ["resume", "--last"]);
    assert.ok(codex.argumentsOfSecond({ reprise: false, reglages: {} }).includes("features.codex_hooks=false"));
  });

  test("la session de préparation : instructions, premier message, rien de Claude", () => {
    const args = codex.argumentsOfSetup("/i.md", "go");
    assert.equal(args.at(-1), "go");
    assert.ok(args.includes('model_instructions_file="/i.md"'));
    assert.ok(!args.some((one) => one.startsWith("--append-system-prompt") || one === "--settings"));
  });

  test("un tour de carte reprend sa session avec exec resume, et rien de Claude", () => {
    const first = codex.argumentsOfTurn({ node: "node", depot: "o/r", numero: 7 }, "hi", undefined);
    assert.equal(first[0], "exec");
    assert.ok(!first.includes("resume") && first.at(-1) === "hi" && first.includes("--json"));
    assert.ok(first.some((one) => one.includes("guard.ts")) && first.some((one) => one.includes("parking.ts")));
    const next = codex.argumentsOfTurn({ node: "node", depot: "o/r", numero: 7 }, "more", "S1");
    assert.deepEqual(next.slice(0, 3), ["exec", "resume", "S1"]);
    for (const args of [first, next]) assert.ok(!args.some((one) => ["-p", "--resume", "--continue", "--allowedTools", "--settings", "--output-format"].includes(one)));
  });

  test("readTurn lit la session, la réponse et l'erreur", () => {
    assert.deepEqual(codex.readTurn(turn("T", "yes").sortie), { session: "T", reponse: "yes" });
    const failed = [{ type: "thread.started", thread_id: "T" }, { type: "turn.failed", error: { message: "boom" } }].map((e) => JSON.stringify(e)).join("\nnot json\n");
    assert.deepEqual(codex.readTurn(failed), { session: "T", erreur: "boom" });
  });

  test("withSettings donne les crochets des tours par -c", () => {
    const args = codex.withSettings(["a"], JSON.stringify({ hooks: { Stop: [] } }));
    assert.deepEqual(args.slice(0, 3), ["a", "-c", "features.codex_hooks=true"]);
  });
});

describe("sur une station Codex", () => {
  test("une conversation de carte lance codex, jamais claude, et reprend sa session", async () => {
    const calls: { program: string; args: string[] }[] = [];
    const answers = [turn("T1", "hello"), turn("T1", "again")];
    const registry = openCardConversations({ claude: "claude", moteur: () => CODEX, node: "node", run: async (program, args) => (calls.push({ program, args }), answers.shift() as Run) });
    await registry.envoyer("p", card(7), "hi");
    await registry.envoyer("p", card(7), "more");
    assert.deepEqual(calls.map((one) => one.program), ["codex", "codex"]);
    assert.equal(calls[0]?.args[0], "exec");
    assert.deepEqual(calls[1]?.args.slice(0, 3), ["exec", "resume", "T1"]);
    assert.deepEqual(registry.lire("p", 7).messages.map((m) => m.texte), ["hi", "hello", "more", "again"]);
  });

  test("l'onglet Second et la session de préparation lancent codex, jamais claude", () => {
    const launches: { commande: string; args: string[] }[] = [];
    const open = () => openTerminals({
      ouvrirPty: (launching) => (launches.push({ commande: launching.commande, args: [...launching.args] }), { write() {}, resize() {}, kill() {}, onData() {}, onExit() {} } as never),
      claude: "claude", moteur: () => CODEX, shell: "sh", persistantIci: false, surSortie() {}, surEtat() {},
      preparation: () => "/instructions.md",
      planDuSecond: (folder, args) => ({ state: "ready", launch: CODEX.launchOfSecond(folder, args), missing: [], tools: [] }),
    });
    const project = { nom: "o/r", depot: "o/r", dossier: "/p" } as never;
    open().espace(project);
    open().setup(project);
    assert.equal(launches.length, 2);
    assert.deepEqual(launches[0]?.args.slice(0, 2), ["resume", "--last"]);
    assert.ok(launches[1]?.args.includes('model_instructions_file="/instructions.md"'));
    assert.ok(launches.every((one) => one.commande === "codex"), JSON.stringify(launches));
    assert.ok(launches.every((one) => !one.args.includes("--settings") && !one.args.includes("--append-system-prompt-file")));
  });
});
