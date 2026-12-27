// The cards « to look at » (vue/todo/look.js): the ticket and the merged PR as links, the screens before and after, Dismiss, and a remark
// that can be sent again after a failure.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { setTheLooks, summaryOf, EXPLAIN, DISMISS, SEND_REMARK } from "../../src/vue/todo/look.js";
import { RETRY } from "../../src/vue/lexicon.js";
import { documentOfFakes } from "../helpers/document-of-fakes.ts";
import type { Fake } from "../helpers/false-vue.ts";

const card = { ticket: 41, titre: "Recolor the Home header", url: "https://github.com/acme/parade/issues/41", pr: 70, prUrl: "https://github.com/acme/parade/pull/70", hash: "a".repeat(64), said: "To look at: PR #70 merged: it changes 1 screen", images: [{ label: "before: home", url: "https://example.com/b.png" }] };
const seen = { kind: "review", screens: [{ name: "home", note: "", build: null, before: { data: "data:image/png;base64,AAAA" }, after: { data: "data:image/png;base64,BBBB" }, reference: null, sample: null }] };
const tick = () => new Promise((resolve) => setImmediate(resolve));
const all = (root: Fake) => [root, ...root.descendants()];
const named = (root: Fake, text: string) => all(root).find((one) => one.balise === "button" && one.textContent === text) as Fake;

function draw(over: Partial<Parameters<typeof setTheLooks>[1]> = {}) {
  const calls: string[] = [];
  const section = setTheLooks(documentOfFakes, {
    cartes: [card],
    projet: `p${Math.random()}`,
    lire: async () => (calls.push("read"), seen as never),
    ecarter: async (ticket) => (calls.push(`dismiss ${ticket}`), { sent: "ok" }),
    remarquer: async (ticket, remark) => (calls.push(`remark ${ticket} ${remark}`), { sent: "ok" }),
    brouillons: new Map(),
    ...over,
  }) as unknown as Fake;
  return { section, calls };
}

describe("the cards to look at, drawn", () => {
  test("no card, no section", () => {
    assert.equal(setTheLooks(documentOfFakes, { cartes: [], projet: "p", lire: async () => seen as never, ecarter: async () => ({ sent: "" }), remarquer: async () => ({ sent: "" }), brouillons: new Map() }), undefined);
  });

  test("the card shows its ticket, its merged PR and the screens before and after", async () => {
    const { section } = draw();
    await tick();
    const text = section.textContent;
    assert.match(text, /1 change merged — look at it when you want; nothing waits for you/);
    assert.ok(text.includes("#41") && text.includes("Recolor the Home header") && text.includes("PR #70") && text.includes("merged"));
    const links = all(section).filter((one) => one.balise === "a") as unknown as { href: string }[];
    assert.deepEqual(links.map(({ href }) => href), [card.url, card.prUrl]);
    const images = all(section).filter((one) => one.balise === "img") as unknown as { src: string }[];
    assert.deepEqual(images.map(({ src }) => src), ["data:image/png;base64,AAAA", "data:image/png;base64,BBBB"]);
  });

  test("screens that cannot be read leave the comment's images as links, and say why", async () => {
    const { section } = draw({ lire: async () => ({ refused: "the images are not the ones the kitchen asked about" }) });
    await tick();
    assert.match(section.textContent, /The screens were not read: the images are not/);
    assert.ok((all(section).filter((one) => one.balise === "a") as unknown as { href: string }[]).some(({ href }) => href === "https://example.com/b.png"));
  });

  test("a risk-zone change merged with no screen shows the kitchen's sentence, which names its risk zone (#6480)", async () => {
    const said = "To look at: PR #70 merged: it touches a risk zone (runtime/src/lock/), and the pass found it reopens no leg of the lethal trifecta";
    const { section } = draw({ cartes: [{ ...card, hash: "none", said, images: [] }], lire: async () => ({ kind: "review", screens: [] }) as never });
    await tick();
    assert.ok(all(section).some((one) => one.balise === "p" && one.textContent === said));
    assert.doesNotMatch(section.textContent, /The screens were not read/);
  });

  test("Dismiss plays once, and the card leaves", async () => {
    const { section, calls } = draw();
    named(section, DISMISS).click();
    await tick();
    assert.deepEqual(calls.filter((one) => one.startsWith("dismiss")), ["dismiss 41"]);
    assert.equal(all(section).some((one) => one.className === "carte-a-regarder" && one.parentElement !== null), false);
  });

  test("a failed remark keeps the words and offers Try again, which sends the same remark", async () => {
    let fail = true;
    const calls2: string[] = [];
    const { section, calls } = draw({ remarquer: async (ticket, remark) => (calls2.push(`remark ${ticket} ${remark}`), fail ? { notSent: "GitHub refused" } : { sent: "ok" }) });
    const field = all(section).find((one) => one.balise === "textarea") as Fake;
    field.value = "Too dark";
    field.declencher("input");
    named(section, SEND_REMARK).click();
    await tick();
    assert.match(section.textContent, /Nothing was sent\. Your remark is still here\. GitHub refused/);
    assert.equal(field.value, "Too dark");
    fail = false;
    named(section, RETRY).click();
    await tick();
    assert.deepEqual(calls2, ["remark 41 Too dark", "remark 41 Too dark"]);
    assert.deepEqual(calls.filter((one) => one.startsWith("dismiss")), []);
  });

  test("an empty remark is not sent", async () => {
    const { section, calls } = draw();
    named(section, SEND_REMARK).click();
    await tick();
    assert.deepEqual(calls.filter((one) => one.startsWith("remark")), []);
  });

  test("folded by default on one line that says nothing waits; the sentence above the cards says it is merged", () => {
    const { section } = draw();
    const fold = section as unknown as { balise: string; open?: boolean };
    assert.equal(fold.balise, "details");
    assert.notEqual(fold.open, true);
    const summary = all(section).find((one) => one.balise === "summary") as Fake;
    assert.equal(summary.textContent, summaryOf(1));
    assert.match(summaryOf(3), /^3 changes merged — look at them when you want; nothing waits for you$/);
    assert.match(EXPLAIN, /already merged.*Dismiss means “seen, fine”.*remark files a new ticket/i);
    assert.ok(all(section).some((one) => one.balise === "p" && one.textContent === EXPLAIN));
  });

  test("the fold is kept: opened, it reports it, and a redraw starts open", () => {
    const seenOpen: boolean[] = [];
    const { section } = draw({ deplier: (opened) => void seenOpen.push(opened) });
    (section as unknown as { open: boolean }).open = true;
    section.declencher("toggle");
    assert.deepEqual(seenOpen, [true]);
    assert.equal((draw({ deplie: true }).section as unknown as { open?: boolean }).open, true);
  });
});
