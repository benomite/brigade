import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { BoardCard } from "../../src/board/kitchen-board.ts";
import type { BoardRead } from "../../src/board/read.ts";
import { tokensTag } from "../../src/board/card-facts.ts";
import { tokensText } from "../../src/vue/components/tokens-by-role/tokens-by-role.js";
import { parseTokensByRole, totalOfRoles, withTokensByRole } from "../../src/board/tokens-by-role.ts";
import { readTokensOfTicketOn } from "../../src/workstation/tokens-of-ticket.ts";
import { card as drawCard } from "../../src/vue/components/card/card.js";
import { renderSheet } from "../../src/vue/sheet/sheet.js";
import { Fake } from "../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const split = { cook: 200_000, pass: 60_000, manager: 20_000, supervisor: 0, closer: 0 };
const answer = (roles: object) => JSON.stringify({ ticket: 1, roles, total: 0 });
const zero = { cook: 0, pass: 0, manager: 0, supervisor: 0, closer: 0 };
const card = (ticket: number, extra: Partial<BoardCard> = {}): BoardCard => ({ ticket, title: `Ticket ${ticket}`, url: "u", tries: 0, pr: null, ...extra });
const readOf = (cards: BoardCard[]) => ({ lu: true, faits: { kitchenBoard: { columns: [{ key: "cooking", title: "Cooking", cards }] } } }) as unknown as BoardRead;
const cardsOf = (read: BoardRead) => (read.faits.kitchenBoard as { columns: { cards: BoardCard[] }[] }).columns[0]!.cards;

describe("tokens by role of a ticket", () => {
  it("reads the command's JSON, and a ticket with no recorded tokens has no split, never a zero one", () => {
    assert.deepEqual(parseTokensByRole(answer(split)), split);
    assert.equal(parseTokensByRole(answer(zero)), undefined);
    assert.equal(parseTokensByRole("not json"), undefined);
    assert.equal(parseTokensByRole(undefined), undefined);
    assert.equal(parseTokensByRole(answer({ cook: 5 })), undefined);
  });

  it("the card takes the sum of its roles as its total, in the tag where the label's total was", async () => {
    const read = await withTokensByRole(readOf([card(1, { tokens: 1000, facts: [{ text: "try 2 of 3" }, { text: "1k tokens" }] }), card(2)]), async (ticket) => (ticket === 1 ? answer(split) : answer(zero)));
    const [first, second] = cardsOf(read) as [BoardCard, BoardCard];
    assert.deepEqual(first.byRole, split);
    assert.equal(first.tokens, totalOfRoles(split));
    assert.equal(first.tokens, 280_000);
    assert.deepEqual(first.facts, [{ text: "try 2 of 3" }, { text: "280k tokens" }]);
    assert.deepEqual(second, card(2));
  });

  it("a command that fails leaves the card as the label made it", async () => {
    const one = card(3, { tokens: 5000, facts: [{ text: "5k tokens" }] });
    assert.deepEqual(cardsOf(await withTokensByRole(readOf([one]), async () => undefined)), [one]);
  });

  it("the runtime's own command gives the split of a station's ledger, retries included", async () => {
    const station = mkdtempSync(join(tmpdir(), "tokens-by-role-"));
    mkdirSync(join(station, "kitchen", "p"), { recursive: true });
    const line = (run: string, role: string, tokens: number) => JSON.stringify({ run, at: 1, role, issue: 4, engine: "any-engine", tokens });
    writeFileSync(join(station, "kitchen", "p", "tokens.jsonl"), [line("1-a", "cook", 100), line("2-a", "cook", 50), line("3-a", "pass", 30)].join("\n") + "\n");
    const locale = { node: process.execPath, runtime: join(import.meta.dirname, "../../../runtime"), racine: station, env: {} };
    assert.deepEqual(parseTokensByRole(await readTokensOfTicketOn(locale, "p")(4)), { ...zero, cook: 150, pass: 30 });
    assert.equal(parseTokensByRole(await readTokensOfTicketOn(locale, "p")(5)), undefined);
  });
});

describe("tokens by role drawn", () => {
  const gestures = { openIssue() {}, openPr() {}, openCard() {}, showCard() {} } as never;
  const withSplit = card(1, { byRole: split, tokens: 280_000, size: "medium", facts: [{ text: "280k tokens" }] });

  it("the card shows a thin bar with one part per role that spent, in its color, and no numbers", () => {
    const made = drawCard(doc, withSplit, { gestures }) as unknown as Fake;
    const bar = made.dessous("div").find((one) => one.className === "tokens-bar") as Fake;
    assert.deepEqual(bar.children.map((part) => part.dataset.role), ["cook", "pass", "manager"]);
    assert.deepEqual(bar.children.map((part) => part.style.getPropertyValue("flex-grow")), ["200000", "60000", "20000"]);
    assert.equal(bar.textContent, "");
    assert.ok(made.textContent.includes("280k tokens"));
  });

  it("the card shows its fact line only without tags, with or without a split", () => {
    for (const byRole of [undefined, split]) {
      const tagged = drawCard(doc, card(3, { size: "medium", facts: [{ text: "280k tokens" }], byRole, fact: { text: "the fact" } }), { gestures }) as unknown as Fake;
      assert.equal(tagged.dessous("p").some((one) => one.className === "board-card-line"), false);
      const bare = drawCard(doc, card(3, { size: "medium", facts: [], byRole, fact: { text: "the fact" } }), { gestures }) as unknown as Fake;
      assert.equal(bare.dessous("p").some((one) => one.className === "board-card-line"), true);
    }
  });

  it("a card with no split has no bar", () => {
    const made = drawCard(doc, card(2, { size: "medium" }), { gestures }) as unknown as Fake;
    assert.equal(made.dessous("div").some((one) => one.className === "tokens-bar"), false);
  });

  it("the sheet lists each role that spent with its mark and tokens, next to the total", () => {
    const model = { projet: "p", ticket: 1, lignes: [], details: undefined, bouton: () => new Fake("button"), fermer: new Fake("button"), relire() {}, gestes: new Fake("div"), pied: [], brouillon: "", surBrouillon() {}, envoyer() {}, byRole: split, total: 280_000 };
    const [, body] = renderSheet(doc, model as never) as unknown as Fake[];
    const list = (body as Fake).dessous("ul").find((one) => one.className === "tokens-list") as Fake;
    assert.deepEqual(list.children.map((row) => row.textContent), ["Cook200k tokens", "Pass60k tokens", "Manager20k tokens", "280k tokens in all"]);
    assert.deepEqual(list.children.slice(0, 3).map((row) => row.children[0]?.dataset.role), ["cook", "pass", "manager"]);
    const bare = renderSheet(doc, { ...model, byRole: undefined, total: undefined } as never) as unknown as Fake[];
    assert.equal((bare[1] as Fake).dessous("ul").some((one) => one.className === "tokens-list"), false);
  });
});

describe("the card and the sheet write a token count the same way", () => {
  for (const tokens of [400, 1_500, 340_000, 2_500_000]) {
    it(`${tokens} tokens`, () => assert.equal(tokensTag(tokens), `${tokensText(tokens)} tokens`));
  }
});
