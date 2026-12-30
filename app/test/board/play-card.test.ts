import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readPlayCard, titlesMergedSince, messageOfPlayAnswer, type PlayCardSources } from "../../src/board/play-card.ts";
import { setThePlayCard, lineOfWhatChanged } from "../../src/vue/components/card/todo-play.js";
import { documentOfFakes } from "../helpers/document-of-fakes.ts";
import type { Fake } from "../helpers/false-vue.ts";

const b64 = (text: string) => Buffer.from(text).toString("base64");
const WITH_PLAY = "- **Play** : `tools/play.sh`\n";
const sources = (over: Partial<PlayCardSources> & { claudeMd?: string; headSha?: string } = {}): PlayCardSources => ({
  base: "main",
  lire: async (path) => (path === "CLAUDE.md" ? { status: 200, data: { content: b64(over.claudeMd ?? WITH_PLAY) } } : { status: 404, data: null }),
  head: async () => ({ status: 200, data: { object: { sha: over.headSha ?? "bbbbbbb1" } } }),
  lastLaunched: () => "aaaaaaa1",
  mergedSince: async () => ["#1 — One", "#2 — Two"],
  ...over,
});
const delivery = (title: string, mergedAt: string | null, base = "main") => ({ title, merged_at: mergedAt, base: { ref: base } });
const drawn = (state: Partial<Parameters<typeof setThePlayCard>[2]> = {}, gestures: Partial<Parameters<typeof setThePlayCard>[3]> = {}, card = { commit: "bbbbbbb1", merged: ["#1 — One"], neverPlayed: false }) =>
  setThePlayCard(documentOfFakes, card, { launching: false, launched: false, failure: null, draft: "", ...state }, { play() {}, write() {}, answer() {}, ...gestures }) as Fake;
const texts = (card: Fake) => card.descendants().map((one) => one.textContent);

describe("the play-the-build card: when it shows", () => {
  test("shown when Play is declared and the base branch moved since the last launch", async () => {
    assert.deepEqual(await readPlayCard(sources()), { commit: "bbbbbbb1", merged: ["#1 — One", "#2 — Two"], neverPlayed: false });
  });
  test("shown, never played, when nothing was launched yet", async () => {
    assert.deepEqual(await readPlayCard(sources({ lastLaunched: () => null })), { commit: "bbbbbbb1", merged: [], neverPlayed: true });
  });
  test("hidden when the base branch has not moved since the last launch", async () => assert.equal(await readPlayCard(sources({ headSha: "aaaaaaa1" })), null));
  test("hidden when the project declares no Play", async () => assert.equal(await readPlayCard(sources({ claudeMd: "- **Doc produit** : `x.md`\n" })), null));
  test("hidden, never a crash, when the base head or CLAUDE.md cannot be read", async () => {
    assert.equal(await readPlayCard(sources({ head: async () => ({ status: 404, data: null }) })), null);
    assert.equal(await readPlayCard(sources({ lire: async () => ({ status: 404, data: null }) })), null);
  });
});

describe("the line of what changed", () => {
  test("the titles merged on the base branch after the last launch, oldest first", () => {
    const pulls = [delivery("#3 — Three", "2026-12-03T00:00:00Z"), delivery("#2 — Two", "2026-12-02T00:00:00Z"), delivery("#1 — Before", "2026-11-01T00:00:00Z"), delivery("#9 — Other base", "2026-12-04T00:00:00Z", "epic/1"), delivery("#8 — Closed unmerged", null)];
    assert.deepEqual(titlesMergedSince(pulls, "main", Date.parse("2026-12-01T00:00:00Z")), ["#2 — Two", "#3 — Three"]);
  });
  test("names the merged tickets, counts them, and says when it never played", () => {
    assert.equal(lineOfWhatChanged({ commit: "c", merged: ["A", "B"], neverPlayed: false }), "Since you played: 2 tickets merged. A; B.");
    assert.match(lineOfWhatChanged({ commit: "c", merged: ["A", "B", "C", "D", "E", "F"], neverPlayed: false }), /6 tickets merged\. A; B; C; D and 2 more\./);
    assert.match(lineOfWhatChanged({ commit: "c", merged: [], neverPlayed: true }), /not played/);
  });
});

describe("the card's gestures", () => {
  test("one click on the dark button launches", () => {
    let launched = 0;
    const card = drawn({}, { play: () => void launched++ });
    const play = card.descendants().find((one) => one.dataset.geste === "jouer")!;
    assert.equal(play.textContent, "Play the build");
    play.click();
    assert.equal(launched, 1);
  });
  test("a failure keeps the card, the button reads Try again and one line gives the reason", () => {
    const card = drawn({ failure: "the Play command exited with code 1" });
    assert.equal(card.descendants().find((one) => one.dataset.geste === "jouer")!.textContent, "Try again");
    assert.ok(texts(card).includes("the Play command exited with code 1"));
  });
  test("the answer under the button is sent to the second", () => {
    const sent: string[] = [];
    const card = drawn({ draft: "the menu has sound" }, { answer: (text) => void sent.push(text) });
    card.descendants().find((one) => one.dataset.geste === "repondre-jeu")!.click();
    assert.deepEqual(sent, ["the menu has sound"]);
    assert.equal(messageOfPlayAnswer("bbbbbbb1234", "the menu\nhas sound"), "I played the current build (bbbbbbb). My answer: the menu has sound");
  });
  test("nothing to send while the field is empty", () => assert.equal(drawn().descendants().find((one) => one.dataset.geste === "repondre-jeu")!.disabled, true));
});
