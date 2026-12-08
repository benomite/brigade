// The sheet laid over the rail (vue/card-open.js): opening, closing, and following the redraws.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openCardOf } from "../src/vue/card-open.js";

const project = { nom: "p" } as never;
const cardOf = (ticket: number, extra: object = {}) => ({ ticket, ouvrable: true, attendu: false, attend: [], dit: [], fiche: {}, ...extra }) as never;

const make = () => {
  const log: string[] = [];
  const kept = new Map([["p#1", 1], ["p#2", 2]]);
  const back = { focus: () => log.push("back") } as unknown as HTMLElement;
  const rail = { contains: (one: unknown) => one === back } as unknown as HTMLElement;
  const sheet = openCardOf({
    card: { focus: () => log.push("card") } as unknown as HTMLElement,
    rail,
    forgotten: [kept],
    readConversation: (_, ticket) => log.push(`conversation ${ticket}`),
    readActions: (_, one: { ticket: number }) => log.push(`actions ${one.ticket}`),
    readDetails: (_, one: { ticket: number }) => log.push(`details ${one.ticket}`),
    render: () => log.push("render"),
  });
  return { sheet, log, kept, back };
};

describe("card open", () => {
  it("opening reads the conversation, the actions and the details, forgets the ticket's old answers and takes the keyboard", () => {
    const { sheet, log, kept, back } = make();
    sheet.open(project, cardOf(1), back);
    assert.deepEqual(log, ["conversation 1", "actions 1", "details 1", "card"]);
    assert.deepEqual([...kept.keys()], ["p#2"]);
    assert.equal(sheet.cardOf(project, 1), true);
    assert.equal(sheet.cardOf(project, 2), false);
    assert.equal(sheet.cardOf({ nom: "q" } as never, 1), false);
  });
  it("closing redraws and gives the keyboard back to the button that opened it, if the rail still holds it", () => {
    const { sheet, log, back } = make();
    sheet.open(project, cardOf(1), back);
    log.length = 0;
    sheet.close();
    assert.deepEqual(log, ["render", "back"]);
    assert.equal(sheet.one, undefined);
    sheet.open(project, cardOf(1), {} as HTMLElement);
    log.length = 0;
    sheet.close();
    assert.deepEqual(log, ["render"]);
  });
  it("following takes the fresh card of the same ticket, reads its gestures again when they changed and redraws only when its sheet changed", () => {
    const { sheet, log, back } = make();
    const first = cardOf(1);
    sheet.open(project, first, back);
    log.length = 0;
    const entry = { n: 1 } as unknown as HTMLElement;
    const same = cardOf(1);
    sheet.follow([same], new Map([[same, entry]]));
    assert.equal(sheet.one?.carte, same);
    assert.equal(sheet.one?.retour, entry);
    assert.deepEqual(log, []);
    const changed = cardOf(1, { attendu: true, fiche: { titre: "x" } });
    sheet.follow([changed], new Map());
    assert.deepEqual(log, ["actions 1", "render"]);
    log.length = 0;
    sheet.follow([cardOf(9)], new Map());
    assert.equal(sheet.one?.carte, changed);
    assert.deepEqual(log, []);
  });
  it("a board card's sheet is not followed by the rail, and finds its new title button by column and ticket", () => {
    const { sheet, back } = make();
    sheet.open(project, cardOf(7, { tableau: { colonne: "Done" } }), back);
    const title = { className: "board-card-title" };
    const item = { dataset: { ticket: "7" }, querySelectorAll: () => [title] };
    const column = { dataset: { colonne: "done" }, querySelectorAll: () => [item] };
    sheet.followBoard({ children: [column] } as never);
    assert.equal(sheet.one?.retour, title as never);
    const other = cardOf(7, { tableau: { colonne: "Done" } });
    sheet.follow([other], new Map());
    assert.notEqual(sheet.one?.carte, other);
  });
});
