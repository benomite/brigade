// A ticket waiting for the chef with no question found is the kitchen's failure, never an ordinary TODO card (#6433): not in the TODO,
// not counted, no answer; the view says the kitchen failed to ask, and what the kitchen does next on its own. Any project: only the
// kitchen's own comments are read.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parkedChefCard, NOT_ASKED, NOT_ASKED_NEXT } from "../src/board/parked-chef-github.ts";
import { withTheWaitOfChef, type WaitOfChef } from "../src/board/wait-of-chef.ts";
import { NOT_ASKED_FACT } from "../src/board/card-facts.ts";
import type { BoardRead } from "../src/board/read.ts";
import type { BoardColumn } from "../src/board/kitchen-board.ts";
import { rail, understand, type Facts } from "../src/facts.ts";
import { isRed, tidyTheRail } from "../src/vue/todo/todo.js";
import { whatAwaitingYou } from "../src/vue/kitchen/kitchen.js";
import { setTheUnasked } from "../src/vue/todo/not-asked.js";
import { documentOfFakes } from "./helpers/document-of-fakes.ts";
import type { Fake } from "./helpers/false-vue.ts";

const trusted = (body: string) => ({ body, author_association: "OWNER", created_at: "2026-12-26T10:00:00Z" });
const UNASKED = parkedChefCard([trusted("Sent back to a cook (try 1/3): red CI")]);
const ASKED = parkedChefCard([trusted("Parked for the chef by its cook: which colour?\n- [resume] Blue\n- [resume] Red")]);
const FACTS: Facts = {
  etat: "ouverte",
  lu: "2026-12-26T10:04:11.000Z",
  compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 1, livres24h: 0 },
  attend: [
    { ticket: 12, titre: "Validate the identifier", url: "https://github.com/o/r/issues/12", chef: UNASKED },
    { ticket: 13, titre: "Pick a colour", url: "https://github.com/o/r/issues/13", chef: ASKED },
    { ticket: 14, titre: "Read from an older station", url: "https://github.com/o/r/issues/14" },
  ],
};

test("a park whose trusted comments ask the chef nothing is read as the kitchen's failure; a question, or an issue with no comment, is not (#6433)", () => {
  assert.deepEqual(UNASKED, { sorte: "parked-chef", texte: `${NOT_ASKED}.\n${NOT_ASKED_NEXT}.`, unasked: true });
  assert.equal(ASKED.unasked, undefined);
  assert.equal(parkedChefCard([]).unasked, undefined, "an issue the kitchen opened parked asks by its own text");
  assert.equal(parkedChefCard([{ body: "Parked for the chef: which colour?", author_association: "NONE" }]).unasked, undefined, "an untrusted comment is not read");
  assert.match(NOT_ASKED, /^The kitchen failed to ask you a question/);
  assert.match(NOT_ASKED_NEXT, /back on the rail, or asks you the real question, on its own/);
});

test("a ticket with no question found is not a TODO card: not red, not counted, no answer, and its card says the failure and what comes next (#6433, 1)", () => {
  const { colonnes: columns } = rail(FACTS);
  const cards = columns.flatMap(({ cartes }) => cartes);
  const [unasked, asked, older] = [12, 13, 14].map((n) => cards.find(({ ticket }) => ticket === n));
  for (const card of [unasked, older]) {
    assert.equal(card?.unasked, true);
    assert.equal(isRed(card as NonNullable<typeof card>), false, "not red: not in the chef's TODO");
    assert.equal(card?.todo, undefined, "nothing to answer");
    assert.equal(card?.chef, undefined);
    assert.equal(card?.ligne, NOT_ASKED);
    assert.equal(card?.signal, NOT_ASKED_NEXT);
    assert.equal(card?.fiche.attendu, `${NOT_ASKED}. ${NOT_ASKED_NEXT}.`);
    assert.equal(card?.parque?.qui, "the kitchen");
    assert.doesNotMatch(JSON.stringify(card), /no question found/);
  }
  assert.equal(isRed(asked as NonNullable<typeof asked>), true);
  assert.deepEqual(whatAwaitingYou(tidyTheRail(columns).colonnes).map(({ ticket }) => ticket), [13]);
  assert.equal(tidyTheRail(columns).compte, "1", "the TODO and Home count only the real question");
});

test("the view says each failure where the TODO sits, in an error line, then what the kitchen does next; nothing failed, nothing is set (#6433, 1)", () => {
  const cards = rail(FACTS).colonnes.flatMap(({ cartes }) => cartes);
  const set = setTheUnasked(documentOfFakes, [...cards, ...cards]) as unknown as Fake;
  const lines = set.children.map((line) => [line.dataset.ligne ?? "", line.textContent]);
  assert.deepEqual(lines, [
    ["erreur", `#12 Validate the identifier · ${NOT_ASKED}.`],
    ["", `${NOT_ASKED_NEXT}.`],
    ["erreur", `#14 Read from an older station · ${NOT_ASKED}.`],
    ["", `${NOT_ASKED_NEXT}.`],
  ]);
  assert.equal(setTheUnasked(documentOfFakes, cards.filter(({ unasked }) => unasked !== true)), undefined);
});

test("what awaits the chef counts no failure, and its board card is medium, with no answer, its fact the failure in yellow (#6433, 1)", () => {
  const card = { ticket: 12, title: "Validate the identifier", url: "https://github.com/o/r/issues/12", tries: 1, pr: null, size: "large" as const, action: "Answer" as const };
  const columns = (["backlog", "ready", "cooking", "pass", "parked", "served"] as const).map((key) => ({ key, title: key, cards: key === "parked" ? [card] : [] })) as BoardColumn[];
  const wait = (ticket: number, chef: WaitOfChef["chef"]): WaitOfChef => ({ ticket, titre: "t", url: "u", depuis: null, quoi: "carte", ligne: "l", ...(chef === undefined ? {} : { chef }) });
  const read = withTheWaitOfChef({ faits: { compteurs: { attend: 9 }, kitchenBoard: { columns } } } as unknown as BoardRead, { attentes: [wait(12, UNASKED), wait(13, ASKED)], illisibles: [] });
  const facts = read.faits as unknown as Facts;
  assert.equal(facts.compteurs.attend, 1);
  const drawn = facts.kitchenBoard?.columns.find(({ key }) => key === "parked")?.cards[0];
  assert.equal(drawn?.size, "medium");
  assert.equal(drawn?.action, undefined);
  assert.deepEqual(drawn?.facts?.[0], { text: NOT_ASKED_FACT, yellow: true });
});

test("the facts the view reads keep a card's failure (#6433)", () => {
  const read = understand(JSON.stringify(FACTS));
  assert.ok(!("informe" in read), JSON.stringify(read));
  assert.equal(read.attend?.[0]?.chef?.unasked, true);
  assert.equal(read.attend?.[1]?.chef?.unasked, undefined);
});
