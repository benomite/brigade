// #5402 — les conversations des cartes : rien ne part avant le premier message, la reprise porte le numéro de session, deux cartes sont
// deux conversations, une erreur reste dite et le message suivant réessaie, et un registre neuf n'a rien.
import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, test } from "node:test";
import { openCardConversations, type Run } from "../src/card-conversations.ts";
import { argumentsOfCard } from "../src/engine/claude.ts";
import { hooksOfParking } from "../../runtime/src/shared/second/hook-of-parking.ts";

const ok = (session: string, result: string): Run => ({ code: 0, sortie: [{ type: "system", session_id: session }, { type: "result", result, is_error: false, session_id: session }].map((e) => JSON.stringify(e)).join("\n") });
const card = (numero: number) => ({ depot: "o/r", numero, dossier: "/p" });

function setup(answers: Run[]) {
  const calls: string[][] = [];
  const registry = openCardConversations({ claude: "claude", node: "node", run: async (_c, args) => (calls.push(args), answers.shift() ?? ok("s", "x")) });
  return { calls, registry };
}

describe("les conversations des cartes", () => {
  test("lire avant tout message ne lance rien, et un registre neuf n'a aucune conversation", () => {
    const { calls, registry } = setup([]);
    assert.deepEqual(registry.lire("p", 1), { messages: [], enCours: false });
    assert.equal(calls.length, 0);
  });

  test("le premier message lance claude avec les arguments de la carte, le suivant reprend la session", async () => {
    const { calls, registry } = setup([ok("S1", "hello"), ok("S1", "again")]);
    await registry.envoyer("p", card(7), "hi");
    assert.equal(calls.length, 1);
    const own = argumentsOfCard({ node: "node", depot: "o/r", numero: 7, reprise: false, others: [hooksOfParking({ node: "node", script: join(import.meta.dirname, "../src/second/parking.ts"), cible: { nom: "o/r", depot: "o/r" } })] });
    assert.deepEqual(calls[0]?.slice(0, own.length), own);
    assert.ok(calls[0]?.includes("-p") && calls[0].includes("hi") && calls[0].includes("stream-json") && !calls[0].includes("--resume"));
    await registry.envoyer("p", card(7), "more");
    assert.equal(calls[1]?.[calls[1].indexOf("--resume") + 1], "S1");
    assert.deepEqual(registry.lire("p", 7).messages.map((m) => m.texte), ["hi", "hello", "more", "again"]);
  });

  test("le lancement réel laisse Bash au second et lui donne la commande de parking", async () => {
    const { calls, registry } = setup([ok("S", "x")]);
    await registry.envoyer("p", card(7), "hi");
    const args = calls[0] ?? [];
    assert.equal(args[args.indexOf("--allowedTools") + 1], "Bash");
    const settings = JSON.parse(args[args.indexOf("--settings") + 1] ?? "{}");
    const commands = settings.hooks.SessionStart.flatMap((h: { hooks: { command: string }[] }) => h.hooks.map((x) => x.command));
    assert.ok(commands.some((c: string) => c.includes("parking.ts")), "parking hook");
    assert.ok(commands.some((c: string) => c.includes("guard.ts")), "guard hook");
    assert.ok(settings.hooks.PreToolUse.some((h: { hooks: { command: string }[] }) => h.hooks.some((x) => x.command.includes("guard.ts"))));
  });

  test("deux cartes ont deux conversations et deux sessions", async () => {
    const { calls, registry } = setup([ok("A", "a"), ok("B", "b"), ok("A", "a2")]);
    await registry.envoyer("p", card(1), "one");
    await registry.envoyer("p", card(2), "two");
    await registry.envoyer("p", card(1), "one more");
    assert.ok(!calls[1]?.includes("--resume"));
    assert.equal(calls[2]?.[calls[2].indexOf("--resume") + 1], "A");
    assert.equal(registry.lire("p", 2).messages.length, 2);
    assert.ok(calls.every((args) => !args.includes("--continue")));
  });

  test("un message pendant un tour est refusé avec sa raison", async () => {
    let release = () => {};
    const registry = openCardConversations({ claude: "c", node: "n", run: () => new Promise((resolve) => (release = () => resolve(ok("S", "r")))) });
    const first = registry.envoyer("p", card(1), "a");
    assert.equal(registry.lire("p", 1).enCours, true);
    const second = await registry.envoyer("p", card(1), "b");
    assert.ok("refus" in second && second.refus.length > 0);
    release();
    await first;
    assert.equal(registry.lire("p", 1).enCours, false);
  });

  test("un tour en échec laisse une erreur et le message suivant réessaie", async () => {
    const { calls, registry } = setup([{ code: 1, sortie: "" }, ok("S", "fine")]);
    await registry.envoyer("p", card(1), "a");
    assert.match(registry.lire("p", 1).erreur ?? "", /code 1/);
    await registry.envoyer("p", card(1), "a again");
    assert.equal(registry.lire("p", 1).erreur, undefined);
    assert.equal(calls.length, 2);
    assert.equal(registry.lire("p", 1).messages.at(-1)?.texte, "fine");
  });

  test("claude absent et tour sans réponse sont dits", async () => {
    const { registry } = setup([{ code: null, sortie: "", erreur: "ENOENT" }, { code: 0, sortie: "" }]);
    await registry.envoyer("p", card(1), "a");
    assert.match(registry.lire("p", 1).erreur ?? "", /ENOENT/);
    await registry.envoyer("p", card(1), "b");
    assert.match(registry.lire("p", 1).erreur ?? "", /without an answer/);
  });

  test("une session inconnue à la reprise démarre une conversation neuve et le dit", async () => {
    const { calls, registry } = setup([ok("S1", "one"), { code: 1, sortie: "No conversation found with session ID: S1" }, ok("S2", "fresh")]);
    await registry.envoyer("p", card(1), "a");
    await registry.envoyer("p", card(1), "b");
    assert.ok(calls[1]?.includes("--resume") && !calls[2]?.includes("--resume"));
    const conversation = registry.lire("p", 1);
    assert.equal(conversation.erreur, undefined);
    assert.ok(conversation.messages.some((m) => m.de === "note" && /new one started from the issue/.test(m.texte)));
    await registry.envoyer("p", card(1), "c");
    assert.equal(calls[3]?.[calls[3].indexOf("--resume") + 1], "S2");
  });

  test("un projet GitLab sans glab prêt : rien ne part, le refus dit la page ou la connexion ; GitHub n'est pas touché", async () => {
    const calls: string[][] = [];
    const registry = openCardConversations({
      claude: "claude",
      node: "node",
      run: async (_c, args) => (calls.push(args), ok("s", "x")),
      avant: async (c) => (c.ticketStore === "gitlab" ? "nothing was sent: `glab` is not signed in to gitlab.com: run `glab auth login --hostname gitlab.com`" : undefined),
    });
    const refused = await registry.envoyer("p", { ...card(3), ticketStore: "gitlab" }, "hi");
    assert.ok("refus" in refused && refused.refus.includes("glab auth login"));
    assert.equal(calls.length, 0);
    assert.deepEqual(registry.lire("p", 3).messages, []);
    assert.deepEqual(await registry.envoyer("p", card(4), "hi"), { envoye: true });
    assert.equal(calls.length, 1);
  });
});
