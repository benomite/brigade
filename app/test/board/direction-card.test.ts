// The long-term question card (#6386): shown when no second is open, the rail and backlog are empty and the Direction says nothing
// more; gone as soon as one of those stops holding; never on a doc that cannot be read.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readDirectionQuestion, readDirection, productDocPath, type ReadFile } from "../../src/board/direction-card.ts";
import { setTheDirectionCard } from "../../src/vue/components/card/todo-direction.js";
import type { KitchenBoard } from "../../src/board/kitchen-board.ts";

const card = (ticket: number, kind?: "idea") => ({ ticket, title: "t", url: "u", tries: 0, pr: null, ...(kind === undefined ? {} : { kind }) });
const board = (cards: Partial<Record<"backlog" | "ready" | "cooking" | "pass" | "parked", ReturnType<typeof card>[]>> = {}): KitchenBoard => ({
  columns: (["backlog", "ready", "cooking", "pass", "parked", "served"] as const).map((key) => ({ key, title: key, cards: (cards as Record<string, ReturnType<typeof card>[]>)[key] ?? [] })),
});
const b64 = (text: string) => Buffer.from(text).toString("base64");
const DOC_SILENT = "# Product\n\n## Direction\n\n### Next milestones\n\n- [x] v1 shipped\n\n### Out of scope\n\n- nothing\n";
const files = (doc: string | null, bindings = "- **Doc produit** : `docs/product.md`\n"): ReadFile => async (path) =>
  path === "CLAUDE.md" ? { status: 200, data: { content: b64(bindings) } } : path === "docs/product.md" && doc !== null ? { status: 200, data: { content: b64(doc) } } : { status: 404, data: null };
const run = (over: { board?: KitchenBoard; secondOuvert?: boolean; lire?: ReadFile } = {}) => readDirectionQuestion({ board: over.board ?? board(), secondOuvert: over.secondOuvert ?? false, lire: over.lire ?? files(DOC_SILENT) });

describe("the long-term question card", () => {
  test("shown, naming the last milestone, when nothing is left to do", async () => {
    const asked = await run();
    assert.equal(asked?.derniere, "v1 shipped");
    assert.match(asked?.question ?? "", /where does this project go, and for whom/i);
    assert.match(asked?.question ?? "", /v1 shipped/);
  });
  test("shown without a milestone name when the Direction section is missing; ideas do not count as backlog", async () => {
    const asked = await run({ board: board({ backlog: [card(3, "idea")] }), lire: files("# Product\n") });
    assert.equal(asked?.derniere, null);
  });
  test("not shown while a second session is open", async () => assert.equal(await run({ secondOuvert: true }), null));
  for (const column of ["ready", "cooking", "pass", "backlog", "parked"] as const)
    test(`not shown with a ticket in ${column}`, async () => assert.equal(await run({ board: board({ [column]: [card(1)] }) }), null));
  test("not shown once a next milestone is written", async () => assert.equal(await run({ lire: files(DOC_SILENT.replace("- [x] v1 shipped", "- [x] v1 shipped\n- v2: sharing")) }), null));
  test("not shown, and no crash, when the product doc cannot be read", async () => {
    assert.equal(await run({ lire: files(null) }), null);
    assert.equal(await run({ lire: files(DOC_SILENT, "no binding here") }), null);
    assert.equal(await run({ lire: async () => { throw new Error("offline"); } }), null);
  });
  test("one card: the project view draws exactly one", async () => {
    const made: string[] = [];
    const doc = { createElement: () => ({ dataset: {}, className: "", append(...n: unknown[]) { made.push(...n.map(String)); }, addEventListener() {} }) };
    const drawn = setTheDirectionCard(doc, { question: "Q?", derniere: null }, { ask: () => {} });
    assert.equal(drawn.dataset.carte, "direction");
  });
  test("reads the bindings and the direction", () => {
    assert.equal(productDocPath("- **Doc produit** : `../x.md`"), null);
    assert.equal(productDocPath("- **Doc produit** : `README.md` — text"), "README.md");
    assert.deepEqual(readDirection("## Direction\n### Next milestones\n1. A\n2. B\n").next, ["A", "B"]);
  });
});
