import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import type { BoardCard } from "../../src/board/kitchen-board.ts";
import type { BoardRead } from "../../src/board/read.ts";
import { parseTokensByTicket, totalOfRoles, withTokensByRole } from "../../src/board/tokens-by-role.ts";
import { readTheTokensByTicket, runTheTokensCommand } from "../../src/tokens-of-project.ts";
import { card as drawCard } from "../../src/vue/components/card/card.js";
import { renderSheet } from "../../src/vue/sheet/sheet.js";
import { Fake } from "../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const split = { cook: 200_000, pass: 60_000, manager: 20_000, supervisor: 0, closer: 0 };
const answer = (byTicket: Record<number, object>) => JSON.stringify(Object.fromEntries(Object.entries(byTicket).map(([ticket, roles]) => [ticket, { roles, total: 0 }])));
const zero = { cook: 0, pass: 0, manager: 0, supervisor: 0, closer: 0 };
const card = (ticket: number, extra: Partial<BoardCard> = {}): BoardCard => ({ ticket, title: `Ticket ${ticket}`, url: "u", tries: 0, pr: null, ...extra });
const readOf = (cards: BoardCard[]) => ({ lu: true, faits: { kitchenBoard: { columns: [{ key: "cooking", title: "Cooking", cards }] } } }) as unknown as BoardRead;
const cardsOf = (read: BoardRead) => (read.faits.kitchenBoard as { columns: { cards: BoardCard[] }[] }).columns[0]!.cards;

describe("tokens by role of a ticket", () => {
  it("reads the command's JSON, and a ticket with no recorded tokens has no split, never a zero one", () => {
    assert.deepEqual([...parseTokensByTicket(answer({ 1: split, 2: zero, 3: { cook: 5 } }))], [[1, split]]);
    assert.equal(parseTokensByTicket("not json").size, 0);
    assert.equal(parseTokensByTicket(undefined).size, 0);
  });

  it("the card takes the sum of its roles as its total, in the tag where the label's total was", async () => {
    const read = await withTokensByRole(readOf([card(1, { tokens: 1000, facts: [{ text: "try 2 of 3" }, { text: "1k tokens" }] }), card(2)]), async () => answer({ 1: split, 2: zero }));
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

  it("the board is read with one call whatever its cards, and a Backlog card gets no split", async () => {
    let calls = 0;
    const board = { lu: true, faits: { kitchenBoard: { columns: [{ key: "backlog", title: "Backlog", cards: [card(1)] }, { key: "cooking", title: "Cooking", cards: [card(2), card(3)] }] } } } as unknown as BoardRead;
    const read = await withTokensByRole(board, async () => (calls++, answer({ 1: split, 2: split, 3: split })));
    const [backlog, cooking] = (read.faits.kitchenBoard as { columns: { cards: BoardCard[] }[] }).columns;
    assert.equal(calls, 1);
    assert.deepEqual(backlog!.cards, [card(1)]);
    assert.deepEqual(cooking!.cards.map(({ byRole }) => byRole), [split, split]);
  });

  it("the runtime's own command gives the split of every ticket of a station's ledger, retries included", async () => {
    const station = mkdtempSync(join(tmpdir(), "tokens-by-role-"));
    mkdirSync(join(station, "kitchen", "p"), { recursive: true });
    const line = (run: string, role: string, tokens: number) => JSON.stringify({ run, at: 1, role, issue: 4, engine: "any-engine", tokens });
    writeFileSync(join(station, "kitchen", "p", "tokens.jsonl"), [line("1-a", "cook", 100), line("2-a", "cook", 50), line("3-a", "pass", 30)].join("\n") + "\n");
    const locale = { node: process.execPath, runtime: join(import.meta.dirname, "../../../runtime"), racine: station, env: {} };
    const byTicket = parseTokensByTicket(await readTheTokensByTicket({ locale, project: "p", run: runTheTokensCommand })());
    assert.deepEqual([...byTicket], [[4, { ...zero, cook: 150, pass: 30 }]]);
  });
});

describe("tokens by role drawn", () => {
  const gestures = { openIssue() {}, openPr() {}, openCard() {}, showCard() {} } as never;
  const withSplit = card(1, { byRole: split, tokens: 280_000, size: "medium", facts: [{ text: "280k tokens" }] });

  it("the card shows a thin bar with one part per role that spent, in its color, and no numbers", () => {
    const made = drawCard(doc, withSplit, { gestures }) as unknown as Fake;
    const bar = made.dessous("div").find((one) => one.className === "tokens-bar") as Fake;
    assert.deepEqual(bar.children.map((part) => part.dataset.role), ["manager", "cook", "pass"]);
    assert.deepEqual(bar.children.map((part) => part.style.getPropertyValue("flex-grow")), ["20000", "200000", "60000"]);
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
    assert.deepEqual(list.children.map((row) => row.textContent), ["Manager20k tokens", "Cook200k tokens", "Pass60k tokens", "280k tokens in all"]);
    assert.deepEqual(list.children.slice(0, 3).map((row) => row.children[0]?.dataset.role), ["manager", "cook", "pass"]);
    const bare = renderSheet(doc, { ...model, byRole: undefined, total: undefined } as never) as unknown as Fake[];
    assert.equal((bare[1] as Fake).dessous("ul").some((one) => one.className === "tokens-list"), false);
  });
});
