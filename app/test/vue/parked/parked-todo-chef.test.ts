// The chef's parked TODO against a fake record set (#4281): which tickets it lists, what each item shows, and what a button
// does. Since #4646 an answered item folds to one line saying the answer, and leaves the TODO at the next reading.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parkedTodo } from "../../../src/vue/parked/parked-todo.js";
import { Fake, repos } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const record = (ticket: number, who: string) => ({ ticket, who, what: `thing ${ticket}`, until: "2026-12-01", step: "pris" });

test("the TODO shows every parked ticket whose who is the chef, and no other", () => {
  const records = [record(11, "chef"), record(12, "Camille"), record(13, "chef"), record(14, "Luc"), record(15, "chef")];
  const todo = parkedTodo(doc, { records, chef: "chef", choices: ["go on"], answer: () => {} }) as unknown as Fake;
  const shown = todo.dessous("li").filter(({ dataset }) => dataset.ticket !== undefined).map(({ dataset }) => Number(dataset.ticket));
  assert.deepEqual(shown.sort(), [11, 13, 15]);
});

test("each item shows who, for what and until when, and one button per choice", () => {
  const records = [
    { ticket: 21, who: "chef", what: "the invoice approval", until: "2026-12-03", step: "pris" },
    { ticket: 22, who: "chef", what: "the logo choice", until: "the vendor answers", step: "pass" },
  ];
  const todo = parkedTodo(doc, { records, chef: "chef", choices: ["go on", "drop it"], answer: () => {} }) as unknown as Fake;
  const items = todo.dessous("li").filter(({ dataset }) => dataset.ticket !== undefined);
  assert.equal(items.length, 2);
  for (const [i, item] of items.entries()) {
    const r = records[i]!;
    assert.equal(item.dataset.ticket, String(r.ticket));
    assert.match(item.textContent, /chef/);
    assert.ok(item.textContent.includes(r.what), "for what");
    assert.ok(item.textContent.includes(r.until), "until when");
    assert.deepEqual(item.dessous("button").map((b) => b.textContent.trim()), ["go on", "drop it"]);
  }
});

test("a button calls answer once with the ticket and the chosen answer, then the item leaves", async () => {
  const records = [
    { ticket: 31, who: "chef", what: "pick a colour", until: "2026-12-01", step: "pris" },
    { ticket: 32, who: "chef", what: "approve the copy", until: "2026-12-02", step: "pass" },
  ];
  const calls: unknown[][] = [];
  const todo = parkedTodo(doc, { records, chef: "chef", choices: ["go on", "drop it"], answer: (...args: unknown[]) => void calls.push(args) }) as unknown as Fake;
  const item = (n: number) => todo.dessous("li").find(({ dataset }) => dataset.ticket === String(n));
  (item(31) ?? assert.fail("no item")).dessous("button").find((b) => b.textContent.trim() === "drop it")?.click();
  await repos();
  assert.deepEqual(calls, [[31, "drop it"]]);
  assert.deepEqual(item(31)?.children.filter(({ hidden }) => !hidden).map(({ textContent }) => textContent), ["#31 · answered: “drop it”"], "the answered item folds to one line saying the answer");
  assert.equal(todo.dessous("p").find(({ className }) => className === "tete-du-todo")?.textContent, "TODO (1)");
  assert.ok(item(32), "the other item stays");
  assert.equal(todo.dessous("textarea").length + todo.dessous("input").length, 0, "nothing to type or paste");
});
