import assert from "node:assert/strict";
import { test } from "node:test";
import { diagramMarker, parseDiagram, readDiagram } from "../../src/shared/design/diagram.ts";
import { LIMITS } from "../../src/shared/design/limits.ts";
import { parseDiagramBlock } from "../../src/kitchen/final-answer.ts";

const good = () => ({
  before: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }, { id: "b", name: "Store", files: [] }], links: [{ from: "a", to: "b" }] },
  after: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }, { id: "c", name: "Diagram", files: ["src/diagram.ts"], change: "added" }], links: [{ from: "a", to: "c" }] },
  question: { text: "Is the card clear?", answers: ["Yes", "No"] },
});
const refused = (mutate: (one: any) => void, why: RegExp) => {
  const one = good();
  mutate(one);
  const read = parseDiagram(JSON.stringify(one));
  assert.ok("invalid" in read, JSON.stringify(read));
  assert.match(read.invalid, why);
};

test("a diagram of parts and links, before and after, with a question and its answers, is read", () => {
  assert.deepEqual(parseDiagram(JSON.stringify(good())), good());
});

test("a part marked added, removed or changed names the files of the delivery; an unmarked one may name none", () => {
  refused((one) => (one.after.parts[1].files = []), /must name the files/);
  refused((one) => (one.before.parts[0].change = "added"), /"change" must be removed or changed on the before side/);
  refused((one) => (one.after.parts[1].change = "removed"), /"change" must be added or changed on the after side/);
  refused((one) => (one.after.parts[1].files = ["/etc/passwd"]), /paths of the delivery/);
});

test("links join known parts; ids are unique", () => {
  refused((one) => one.after.links.push({ from: "a", to: "zz" }), /joins a part that is not in "after"/);
  refused((one) => (one.after.parts[1].id = "a"), /used twice/);
});

test("the question has from 2 to 6 different answers", () => {
  refused((one) => (one.question.answers = ["Yes"]), /from 2 to 6/);
  refused((one) => (one.question.answers = ["Yes", "Yes"]), /differ/);
  refused((one) => (one.question.text = " "), /"question"/);
});

test("a diagram outside the limits, with a hidden character, or unreadable is refused", () => {
  refused((one) => (one.after.parts = Array.from({ length: LIMITS.parts + 1 }, (_, i) => ({ id: `p${i}`, name: "x", files: [] }))), /parts in "after"/);
  refused((one) => (one.before.links = Array.from({ length: LIMITS.links + 1 }, () => ({ from: "a", to: "b" }))), /links in "before"/);
  refused((one) => (one.before.parts[0].files = Array.from({ length: LIMITS.partFiles + 1 }, (_, i) => `f${i}`)), /files: at most/);
  refused((one) => (one.before.parts[0].name = "a‮b"), /name/);
  refused((one) => (one.question.text = "x".repeat(LIMITS.text + 1)), /question/);
  assert.match((parseDiagram("{") as { invalid: string }).invalid, /not valid JSON/);
  assert.match((parseDiagram("[]") as { invalid: string }).invalid, /not a JSON object/);
  assert.match((parseDiagram(JSON.stringify({ ...good(), pad: "x".repeat(LIMITS.diagramBytes) })) as { invalid: string }).invalid, /over/);
});

test("the format has no case for a project, an engine or a language: a part is a name and files, whatever they are", () => {
  const one = good();
  one.before.parts[0]!.name = "Scène Godot";
  one.before.parts[0]!.files = ["scenes/main.tscn"];
  assert.ok(!("invalid" in parseDiagram(JSON.stringify(one))));
});

test("the marker keeps the diagram with the request and reads back, accents and emoji included; a missing marker reads as none", () => {
  const one = good();
  one.question.text = "Écran 🍳 clair ?";
  const body = `The pass approves PR #1, but x.\n\n<!-- brigade:review-request -->\n${diagramMarker(JSON.stringify(one))}`;
  assert.deepEqual(readDiagram(body), one);
  assert.equal(readDiagram("nothing here"), null);
});

test("an oversized or unreadable diagram is kept cut, and refused when read, so the card says why", () => {
  const huge = JSON.stringify({ ...good(), pad: "é".repeat(LIMITS.diagramBytes) });
  const marker = diagramMarker(huge);
  assert.ok(marker.length < 60_000);
  assert.match((readDiagram(marker) as { invalid: string }).invalid, /over|not valid JSON/);
  assert.match((readDiagram(diagramMarker("not json")) as { invalid: string }).invalid, /not valid JSON/);
});

test("the pass's last ```diagram block is the one kept", () => {
  assert.equal(parseDiagramBlock("a\n```diagram\n{\"x\":1}\n```\nb\n```diagram\n{\"x\":2}\n```\nVERDICT: merge"), '{"x":2}');
  assert.equal(parseDiagramBlock("VERDICT: merge"), null);
});
