// A ticket's life on one line (#4045): a stretch per step, as long as the step lasted; scrubbed with the pointer or the
// arrow keys, the line under it says the step shown, with its time and its cost. Played before a false document.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Event } from "../../../src/details-github.ts";
import { renderTimeline } from "../../../src/vue/sheet/timeline.js";
import { Fake } from "../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const LIFE: Event[] = [
  { event: "filed", at: "2026-11-30T09:00:00.000Z" },
  { event: "taken", at: "2026-11-30T10:00:00.000Z" },
  { event: "delivered", at: "2026-11-30T13:00:00.000Z", tokens: 340_000 },
  { event: "sent back", at: "2026-11-30T14:00:00.000Z", try: 1, tokens: 40_000 },
  { event: "taken", at: "2026-11-30T14:00:00.000Z", try: 2, tokens: 900_000 },
  { event: "merged", at: "2026-11-30T19:00:00.000Z" },
];
let sheets = 0;
function draw(steps = LIFE, key = `orchard#${++sheets}`) {
  const [total, line, said] = renderTimeline(doc, key, steps) as Fake[];
  if (line === undefined || said === undefined) assert.fail("no line");
  const stretches = line.children;
  const shown = () => stretches.findIndex(({ className }) => className.split(" ").includes("choisi"));
  return { total, line, said, stretches, shown, key };
}

describe("a ticket's life on one line (#4045)", () => {
  test("one stretch per step, as long as its step lasted; the whole time and cost above it", () => {
    const { total, line, stretches } = draw();
    assert.equal(total?.textContent, "10 h in all · 1.3M tokens");
    assert.equal(line.role, "slider");
    assert.deepEqual(stretches.map(({ dataset }) => dataset.event), ["filed", "taken", "delivered", "sent back", "taken", "merged"]);
    assert.deepEqual(stretches.map(({ style }) => style.getPropertyValue("--duree")), ["0.1", "0.3", "0.1", "0", "0.5", "0"]);
  });

  test("a legend under the line names its marks: a step, a send-back when there is one, a stretch as long as its step (#6435)", () => {
    const legendOf = (steps: Event[]) => (renderTimeline(doc, `orchard#${++sheets}`, steps) as Fake[])[3];
    const full = legendOf(LIFE) ?? assert.fail("no legend");
    assert.equal(full.className, "legende");
    assert.deepEqual(full.children.map(({ textContent }) => textContent), ["a step", "sent back by the pass", "as long as its step lasted"]);
    assert.deepEqual(full.children.map((item) => item.children[0]?.dataset.event), [undefined, "sent back", undefined]);
    const smooth = legendOf(LIFE.filter(({ event }) => event !== "sent back")) ?? assert.fail("no legend");
    assert.deepEqual(smooth.children.map(({ textContent }) => textContent), ["a step", "as long as its step lasted"]);
    assert.equal(legendOf(LIFE.slice(0, 1)), undefined);
  });

  test("it opens on the last step, the ticket's state now: no duration for it", () => {
    const { said, line, shown } = draw();
    assert.equal(shown(), 5);
    assert.equal(said.textContent, "2026-11-30 19:00 · merged");
    assert.equal((line as unknown as { ariaValueText: string }).ariaValueText, said.textContent);
  });

  test("passing the pointer over a stretch, or a click on it, says its step: when, what, how long, what it cost", () => {
    const { said, stretches, shown } = draw();
    stretches[1]?.declencher("pointerenter");
    assert.equal(shown(), 1);
    assert.equal(said.textContent, "2026-11-30 10:00 · taken by a cook · 3 h");
    stretches[4]?.click();
    assert.equal(said.textContent, "2026-11-30 14:00 · taken by a cook, try 2 · 5 h · 900k tokens");
    stretches[2]?.declencher("pointerenter");
    assert.equal(said.textContent, "2026-11-30 13:00 · delivered · 1 h · 340k tokens");
  });

  test("the arrow keys step through it, Home and End go to its ends, and it stops there", () => {
    const { line, said, shown } = draw();
    line.declencher("keydown", { key: "ArrowLeft" });
    assert.equal(shown(), 4);
    line.declencher("keydown", { key: "ArrowLeft" });
    assert.equal(said.textContent, "2026-11-30 14:00 · sent back, try 1 · under a minute · 40k tokens");
    line.declencher("keydown", { key: "Home" });
    line.declencher("keydown", { key: "ArrowLeft" });
    assert.equal(shown(), 0);
    assert.equal(said.textContent, "2026-11-30 09:00 · filed · 1 h");
    line.declencher("keydown", { key: "End" });
    line.declencher("keydown", { key: "ArrowRight" });
    assert.equal(shown(), 5);
    line.declencher("keydown", { key: "a" });
    assert.equal(shown(), 5);
  });

  test("a sheet drawn again keeps the step shown", () => {
    const { stretches, key } = draw();
    stretches[2]?.click();
    assert.equal(draw(LIFE, key).shown(), 2);
  });

  test("a single step: no whole time, the step alone", () => {
    const [line, said, more] = renderTimeline(doc, "orchard#single", [{ event: "filed", at: "2026-11-30T09:00:00.000Z" }]) as Fake[];
    assert.equal(more, undefined);
    assert.equal(line?.children.length, 1);
    assert.equal(said?.textContent, "2026-11-30 09:00 · filed");
  });
});
