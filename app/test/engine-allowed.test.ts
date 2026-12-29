import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { openCardConversations, type Run } from "../src/card-conversations.ts";
import { CLAUDE, CODEX } from "../src/engine/index.ts";
import { openTerminals, type Launch } from "../src/terminals.ts";

const FAKE_CLAUDE = join(import.meta.dirname, "helpers/fake-claude.sh");

function project(t: TestContext, kitchen: string | undefined) {
  const folder = mkdtempSync(join(tmpdir(), "engine-allowed-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  if (kitchen !== undefined) {
    mkdirSync(join(folder, ".brigade"));
    writeFileSync(join(folder, ".brigade", "kitchen.json"), kitchen);
  }
  return folder;
}

function secondOf(folder: string, engine = CLAUDE) {
  const launched: Launch[] = [];
  const terminals = openTerminals({
    ouvrirPty: (launching) => (launched.push(launching), { ecrire() {}, tuer() {}, redimensionner() {} }),
    claude: FAKE_CLAUDE,
    moteur: () => engine,
    shell: "/bin/sh",
    surSortie() {},
    surEtat() {},
  });
  return { launched, terminals, second: () => terminals.espace({ nom: "essai", dossier: folder }).find(({ genre }) => genre === "second")! };
}

async function conversationOf(folder: string, engine = CLAUDE) {
  const commands: string[] = [];
  const registry = openCardConversations({ claude: FAKE_CLAUDE, moteur: () => engine, node: "node", run: async (command): Promise<Run> => (commands.push(command), { code: 0, sortie: "" }) });
  const sent = await registry.envoyer("p", { depot: "o/r", numero: 1, dossier: folder }, "hi");
  return { commands, sent };
}

describe("a project allows the engines its kitchen.json lists", () => {
  test("an allowed engine, or no key at all, launches the second and the conversations", async (t) => {
    for (const kitchen of [undefined, "{}", JSON.stringify({ engines: ["claude-subscription", "codex"] })]) {
      const folder = project(t, kitchen);
      const { launched, second } = secondOf(folder);
      const shown = second();
      assert.equal(launched.length, 1, String(kitchen));
      assert.equal(shown.empeche, undefined);
      assert.equal((await conversationOf(folder)).commands.length, 1);
    }
  });

  test("a forbidden engine launches nothing, says what the project allows and which engine the station has, and never falls back", async (t) => {
    const folder = project(t, JSON.stringify({ engines: ["codex"] }));
    const { launched, second } = secondOf(folder);
    const shown = second();
    assert.equal(launched.length, 0);
    assert.match(shown.empeche?.reason ?? "", /allows the engines codex.*app engine is claude-subscription/);
    const { commands, sent } = await conversationOf(folder);
    assert.equal(commands.length, 0);
    assert.ok("refus" in sent && /allows the engines codex.*app engine is claude-subscription/.test(sent.refus));
    assert.equal(secondOf(folder, CODEX).second().empeche, undefined);
  });

  test("a malformed engines value allows no engine and says what is wrong", async (t) => {
    for (const engines of ['"codex"', "[1]", "[]", '[""]', "{}"]) {
      const folder = project(t, `{"engines": ${engines}}`);
      const { launched, second } = secondOf(folder);
      const shown = second();
      assert.equal(launched.length, 0, engines);
      assert.ok(shown.empeche !== undefined, engines);
      assert.equal((await conversationOf(folder)).commands.length, 0, engines);
    }
    const reason = secondOf(project(t, '{"engines": "codex"}')).second().empeche?.reason ?? "";
    assert.match(reason, /must be a list of engine ids/);
  });
});
