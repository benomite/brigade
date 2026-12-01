// The sketch screen (spec 8.6): the same view as the design review, with sketches. Nothing is selected at first; the answer is one
// `choose` with a letter or one `others` with a comment, sent once.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cardOfChefOfTodo } from "../../../src/card-todo.ts";
import { designReview } from "../../../src/vue/design-review/design-review.js";
import { setTheCard } from "../../../src/vue/cards-of-chef/cards-of-chef.js";
import { actionsOfTodo } from "../../../src/vue/kitchen/kitchen.js";
import { Fake, repos } from "../../helpers/false-vue.ts";

const doc = { createElement: (tag: string) => new Fake(tag) };
const PNG = "data:image/png;base64,iVBORw0KGgo=";
const IMAGES = "c".repeat(64);
const XSS = "<img src=x onerror=alert(1)>";
const sketch = (letter: string, over: object = {}) => ({ letter, name: `Name ${letter}`, reason: `Reason ${letter}`, recommended: letter === "B", image: { data: PNG }, ...over });
const seenOf = (list: object[] = [sketch("A"), sketch("B"), sketch("C")]) =>
  ({ kind: "sketches", request: { kind: "sketches", head: "a".repeat(40), images: IMAGES }, question: "Which layout for the cards?", issueUrl: "https://github.com/acme/parade/issues/41", sketches: list }) as never;

function mount(over: { seen?: unknown; phone?: boolean; send?: (answer: unknown) => Promise<unknown> } = {}) {
  const log = { sent: [] as unknown[], closes: 0 };
  const view = designReview(doc, {
    project: { name: "parade", accent: "#f2994a" },
    seen: (over.seen ?? seenOf()) as never,
    phone: over.phone === true,
    send: (async (answer: unknown) => (log.sent.push(answer), over.send === undefined ? { sent: true } : over.send(answer))) as never,
    retry: () => {},
    openPr: () => {},
    close: () => void log.closes++,
  }) as Fake;
  return { view, log };
}
const by = (view: Fake, text: string): Fake => view.dessous("button").find((one) => one.textContent === text) ?? assert.fail(`no button "${text}"`);
const loadAll = (view: Fake) => view.dessous("img").forEach((img) => img.declencher("load"));
const type = (view: Fake, text: string) => {
  const field = view.dessous("textarea")[0] ?? assert.fail("no field");
  field.value = text;
  field.declencher("input");
};
const shown = (view: Fake) => view.dessous("figure").filter((one) => !one.hidden);

describe("the sketches", () => {
  test("three sketches side by side with their letter, name, reason and Recommended; the question and the promise", () => {
    const { view } = mount();
    assert.equal(shown(view).length, 3);
    for (const letter of ["A", "B", "C"]) by(view, `${letter}. Name ${letter}`);
    assert.match(view.textContent, /Reason C/);
    assert.equal(view.textContent.split("Recommended").length, 2, "one sketch is recommended");
    assert.match(view.textContent, /Which layout for the cards\?/);
    assert.match(view.textContent, /These are sketches\. Nothing is coded until you choose\./);
  });

  test("two sketches", () => {
    const { view } = mount({ seen: seenOf([sketch("A"), sketch("B")]) });
    assert.equal(shown(view).length, 2);
  });

  test("nothing is selected at first, not even the recommended one; Choose a sketch is off", () => {
    const { view, log } = mount();
    loadAll(view);
    for (const one of view.dessous("figure")) assert.notEqual(one.dessous("button")[0]?.ariaPressed, "true");
    assert.equal(by(view, "Choose a sketch").disabled, true);
    by(view, "Choose a sketch").click();
    assert.deepEqual(log.sent, []);
  });

  test("choosing sends the letter, with and without a comment", () => {
    const first = mount();
    loadAll(first.view);
    by(first.view, "B. Name B").click();
    assert.equal(by(first.view, "Choose B").disabled, false);
    by(first.view, "Choose B").click();
    assert.deepEqual(first.log.sent, [{ decision: "choose", choice: "B", images: IMAGES, text: "" }]);
    const second = mount();
    loadAll(second.view);
    by(second.view, "C. Name C").click();
    type(second.view, " Smaller please ");
    by(second.view, "Choose C").click();
    assert.deepEqual(second.log.sent, [{ decision: "choose", choice: "C", images: IMAGES, text: "Smaller please" }]);
  });

  test("a choice waits for its image; the choice is sent once", async () => {
    let finish: (value: unknown) => void = () => {};
    const { view, log } = mount({ send: () => new Promise((done) => (finish = done)) });
    by(view, "A. Name A").click();
    assert.equal(by(view, "Choose A").disabled, true, "the image is not loaded");
    loadAll(view);
    by(view, "Choose A").click();
    by(view, "Choose A").click();
    assert.equal(log.sent.length, 1);
    assert.equal(by(view, "Ask for other sketches").disabled, true);
    finish({ sent: true });
    await repos();
  });

  test("Ask for other sketches needs a comment and sends `others`", () => {
    const { view, log } = mount();
    assert.equal(by(view, "Ask for other sketches").disabled, true);
    type(view, "   ");
    assert.equal(by(view, "Ask for other sketches").disabled, true);
    by(view, "Ask for other sketches").click();
    assert.deepEqual(log.sent, []);
    type(view, " Try a list ");
    by(view, "Ask for other sketches").click();
    assert.deepEqual(log.sent, [{ decision: "others", images: IMAGES, text: "Try a list" }]);
  });

  test("a sketch whose image failed cannot be chosen, another one can", () => {
    const { view, log } = mount({ seen: seenOf([sketch("A", { image: { error: "HTTP 500" } }), sketch("B"), sketch("C")]) });
    loadAll(view);
    assert.match(view.textContent, /This image could not be read\./);
    assert.equal(by(view, "A. Name A").disabled, true);
    by(view, "A. Name A").click();
    assert.equal(by(view, "Choose a sketch").disabled, true);
    by(view, "B. Name B").click();
    by(view, "Choose B").click();
    assert.equal((log.sent[0] as { choice: string }).choice, "B");
  });

  test("an image that fails after the pick takes the pick back", () => {
    const { view } = mount();
    const imgs = view.dessous("img");
    imgs.forEach((img) => img.declencher("load"));
    by(view, "A. Name A").click();
    imgs[0]?.declencher("error");
    assert.equal(by(view, "Choose a sketch").disabled, true);
  });

  test("names, reasons and the question are text", () => {
    const seen = { ...(seenOf([sketch("A", { name: XSS, reason: XSS }), sketch("B")]) as object), question: XSS } as never;
    const { view } = mount({ seen });
    assert.ok(view.textContent.split(XSS).length > 3);
    assert.equal(view.dessous("img").length, 2);
  });

  test("Esc closes and sends nothing; arrows do not break the view", () => {
    const { view, log } = mount();
    view.declencher("keydown", { key: "ArrowRight", target: view });
    assert.equal(shown(view).length, 3);
    view.declencher("keydown", { key: "Escape" });
    assert.equal(log.closes, 1);
    assert.deepEqual(log.sent, []);
  });
});

describe("what happens after sending", () => {
  test("chose B", async () => {
    const { view } = mount();
    loadAll(view);
    by(view, "B. Name B").click();
    by(view, "Choose B").click();
    await repos();
    assert.match(view.textContent, /You chose B/);
    assert.match(view.textContent, /The kitchen builds it\. You will see the finished screens before they are merged\./);
  });

  test("new sketches requested", async () => {
    const { view } = mount();
    type(view, "Another idea");
    by(view, "Ask for other sketches").click();
    await repos();
    assert.match(view.textContent, /New sketches requested/);
    assert.match(view.textContent, /A cook gets your comment and draws new sketches\. Nothing is coded\./);
  });

  test("the results of the review stay: not sent keeps the answer, Try again sends the same one", async () => {
    const { view, log } = mount({ send: async () => ({ notSent: "no" }) });
    loadAll(view);
    by(view, "A. Name A").click();
    by(view, "Choose A").click();
    await repos();
    assert.match(view.textContent, /Nothing was sent\. Your answer is still here\./);
    by(view, "Try again").click();
    await repos();
    assert.deepEqual(log.sent[0], log.sent[1]);
  });
});

describe("phone", () => {
  test("one sketch at a time with previous and next; the comment opens full screen", () => {
    const { view, log } = mount({ phone: true });
    loadAll(view);
    assert.equal(shown(view).length, 1);
    assert.match(shown(view)[0]?.textContent ?? "", /Name A/);
    by(view, "Next").click();
    assert.match(shown(view)[0]?.textContent ?? "", /Name B/);
    by(view, "Previous").click();
    by(view, "Next").click();
    by(view, "B. Name B").click();
    const asker = view.descendants().find((one) => one.className === "revue-demande-plein") as Fake;
    assert.equal(asker.hidden, true);
    by(view, "Add a comment").click();
    assert.equal(asker.hidden, false);
    type(view, "Bigger");
    by(view, "Ask for other sketches").click();
    assert.deepEqual(log.sent, [{ decision: "others", images: IMAGES, text: "Bigger" }]);
    for (const one of view.dessous("button")) assert.equal(one.dataset.taille, "grand", `"${one.textContent}" is a target of 44px`);
  });
});

describe("the card says Choose a direction and opens the view", () => {
  const todo = cardOfChefOfTodo({ sorte: "parked:chef", texte: "Choose a direction for the cards", design: "sketches" }) ?? assert.fail("no card");

  test("phone card and board entry", () => {
    const opened: string[] = [];
    const [, body] = setTheCard(doc, { carte: { projet: "parade", ticket: 41, todo }, total: 1, brouillon: "", enRoute: false, retour: () => {}, ecrire: () => {}, repondre: () => {}, revue: () => void opened.push("open") }) as unknown as Fake[];
    by(body as Fake, "Choose a direction").click();
    assert.deepEqual(opened, ["open"]);
    assert.equal((body as Fake).dessous("textarea").length, 0);
    const card = { ticket: 41, titre: "t", ouvrable: true, attendu: true, attend: [], dit: [], fiche: {}, todo } as never;
    assert.deepEqual(actionsOfTodo(card, { etat: () => ({}), jouer: () => {} } as never), [{ texte: "Choose a direction", recommande: true, sorte: "repondre", ouvre: true }]);
  });
});
