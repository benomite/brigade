import assert from "node:assert/strict";
import { test } from "node:test";
import { diagramMarker, diagramRefusal, parseDiagram, readDiagram } from "../../src/shared/design/diagram.ts";
import { LIMITS } from "../../src/shared/design/limits.ts";

const good = () => ({
  before: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }, { id: "b", name: "Store", files: ["src/store.ts"], change: "removed" }], links: [{ from: "a", to: "b" }] },
  after: { parts: [{ id: "a", name: "Reader", files: ["src/read.ts"], change: "changed" }, { id: "c", name: "Diagram", files: ["src/diagram.ts"], change: "added" }], links: [{ from: "a", to: "c" }] },
  question: { text: "Is the card clear?", why: "The reader now draws the diagram it saves.", answers: ["Yes", "No"] },
});
const delivered = ["src/read.ts", "src/store.ts", "src/diagram.ts"];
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
  refused((one) => (one.before.parts[1].change = "changed"), /the same parts/);
  refused((one) => (one.before.parts[0].change = "added"), /"change" must be removed or changed on the before side/);
  refused((one) => (one.after.parts[1].change = "removed"), /"change" must be added or changed on the after side/);
  refused((one) => (one.after.parts[1].files = ["/etc/passwd"]), /paths of the delivery/);
});

test("links join known parts; ids are unique", () => {
  refused((one) => one.after.links.push({ from: "a", to: "zz" }), /after link 2 must join, by "from" and "to", two parts of "after"/);
  refused((one) => (one.after.parts[1].id = "a"), /used twice/);
});

test("the question is one plain sentence, its why one line, and its 2 to 6 short different answers start with the pass's recommended one (#6651)", () => {
  const question = /"question" must be \{"text": one plain sentence, "why": one line, "answers": the pass's recommended answer first, then the others\}, from 2 to 6 different answers of at most 60 characters/;
  refused((one) => (one.question.answers = ["Yes"]), question);
  refused((one) => (one.question.answers = ["Yes", "Yes"]), question);
  refused((one) => (one.question.answers = ["a", "b", "c", "d", "e", "f", "g"]), question);
  refused((one) => (one.question.answers = ["Yes", "No, because the store keeps every card the reader has ever saved"]), question);
  refused((one) => (one.question.answers = ["Yes", "No,\nnot now"]), question);
  refused((one) => (one.question.text = " "), question);
  refused((one) => (one.question.text = "Is the card clear? Or should the reader keep its store?"), question);
  refused((one) => (one.question.text = "Is the card clear\nnow?"), question);
  refused((one) => (one.question.text = "Is `read.ts` clear?"), question);
  refused((one) => (one.question.text = `${"x".repeat(LIMITS.line)}?`), question);
  refused((one) => delete one.question.why, question);
  refused((one) => (one.question.why = "One line.\nTwo lines."), question);
  refused((one) => (one.question.why = "y".repeat(LIMITS.line + 1)), question);
  const read = parseDiagram(JSON.stringify(good()));
  assert.deepEqual("invalid" in read ? read : read.question.answers[0], "Yes");
});

test("before and after show the same parts, so only what was added, removed or changed differs, never the size of the delivery (#6651)", () => {
  refused((one) => one.after.parts.push({ id: "b", name: "Store", files: [] }), /the same parts/);
  refused((one) => (one.after.parts[0].name = "Reader of cards"), /the same parts/);
  refused((one) => (one.after.parts[0].change = undefined), /the same parts/);
  refused((one) => {
    one.before.parts.push({ id: "s", name: "Screen", files: [] });
    one.after.parts.splice(0, 0, { id: "s", name: "Screen", files: [] });
  }, /the same parts/);
  refused((one) => (one.before.parts.splice(0, 1), (one.before.links = [])), /the same parts/);
  const unchanged = good();
  unchanged.before.parts.push({ id: "s", name: "Screen", files: [] } as never);
  unchanged.after.parts.push({ id: "s", name: "Screen", files: [] } as never);
  assert.ok(!("invalid" in parseDiagram(JSON.stringify(unchanged))));
});

test("a diagram has at most six parts, before and after together (#6651)", () => {
  const box = (i: number) => ({ id: `p${i}`, name: `Part ${i}`, files: [] });
  const six = good();
  for (const i of [1, 2, 3]) [six.before.parts, six.after.parts].forEach((parts) => parts.push(box(i) as never));
  assert.equal(LIMITS.parts, 6);
  assert.ok(!("invalid" in parseDiagram(JSON.stringify(six))));
  refused((one) => [1, 2, 3, 4].forEach((i) => [one.before.parts, one.after.parts].forEach((parts) => parts.push(box(i)))), /7 parts in the diagram, before and after together: at most 6/);
  refused((one) => {
    one.before.parts = Array.from({ length: LIMITS.parts + 1 }, (_, i) => box(i));
    one.after.parts = Array.from({ length: LIMITS.parts + 1 }, (_, i) => box(i));
    one.before.links = one.after.links = [];
  }, /7 parts in the diagram/);
});

test("a part named by a file is refused, whatever the project or language: the files live in \"files\", behind the full text (#6651)", () => {
  assert.equal(diagramRefusal(JSON.stringify(good()), delivered), null);
  for (const name of ["read.ts", "The reader (src/read.ts)", "Reader: READ.TS.", "lib/other/thing.rs", "scenes/main.tscn"]) {
    const one = good();
    one.before.parts[0]!.name = one.after.parts[0]!.name = name;
    assert.match(diagramRefusal(JSON.stringify(one), delivered) as string, /parts named by a file/, name);
  }
  const plain = good();
  plain.before.parts[0]!.name = plain.after.parts[0]!.name = "Read/write of the card, v2.0";
  assert.equal(diagramRefusal(JSON.stringify(plain), delivered), null);
});

test("a diagram outside the limits, with a hidden character, or unreadable is refused", () => {
  refused((one) => (one.before.links = Array.from({ length: LIMITS.links + 1 }, () => ({ from: "a", to: "b" }))), /links in "before"/);
  refused((one) => (one.before.parts[0].name = "a‮b"), /name/);
  refused((one) => (one.question.text = "x".repeat(LIMITS.text + 1)), /question/);
  refused((one) => (one.question.why = "a‮b"), /"question"/);
  assert.match((parseDiagram("{") as { invalid: string }).invalid, /not valid JSON/);
  assert.match((parseDiagram("[]") as { invalid: string }).invalid, /not a JSON object/);
  assert.match((parseDiagram(JSON.stringify({ ...good(), pad: "x".repeat(LIMITS.diagramBytes) })) as { invalid: string }).invalid, /over/);
});

test("the format has no case for a project, an engine or a language: a part is a name and files, whatever they are", () => {
  const one = good();
  one.before.parts[0]!.name = one.after.parts[0]!.name = "Scène Godot";
  one.before.parts[0]!.files = one.after.parts[0]!.files = ["scenes/main.tscn"];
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
