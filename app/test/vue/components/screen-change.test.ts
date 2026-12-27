// One screen change (components/screen-change/): its name, before and after side by side on a computer, one at a time on a
// phone, a new screen with its only image, an image that cannot be read with its reason. The design review and the card to
// look at both draw their screens through it, and nothing else of the view draws before and after.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, test } from "node:test";
import { IMAGE_FAILED, screenChange } from "../../../src/vue/components/screen-change/screen-change.js";
import { designReview } from "../../../src/vue/design-review/design-review.js";
import { setTheLooks } from "../../../src/vue/todo/look.js";
import { RETRY } from "../../../src/vue/lexicon.js";
import { documentOfFakes } from "../../helpers/document-of-fakes.ts";
import { Fake } from "../../helpers/false-vue.ts";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const OTHER = "data:image/png;base64,AAAA";
const XSS = "<img src=x onerror=alert(1)>";
const pair = { name: "Home header", note: "The header takes the project color.", before: { data: PNG }, after: { data: OTHER } };

const draw = (screen: object, over: { phone?: boolean; retry?: () => void; changed?: (mode: string) => void } = {}) =>
  screenChange(documentOfFakes, { screen: screen as never, phone: over.phone === true, retry: over.retry, changed: over.changed as never }) as Fake & { show(mode: string): void; ready(): boolean };
const onScreen = (one: Fake) => {
  for (let up: Fake | null = one; up !== null; up = up.parentElement) if (up.hidden) return false;
  return true;
};
const shown = (root: Fake) => root.dessous("figure").filter(onScreen).map((one) => one.dessous("figcaption")[0]?.textContent);
const tabs = (root: Fake) => root.dessous("button").filter((one) => one.dataset.mode !== undefined);
const tab = (root: Fake, text: string) => tabs(root).find((one) => one.textContent === text) ?? assert.fail(`no tab "${text}"`);

describe("one screen change", () => {
  test("on a computer: its name, its note, before and after side by side, and a tab shows one of them", () => {
    const root = draw(pair);
    assert.equal(root.dessous("h3")[0]?.textContent, "Home header");
    assert.match(root.textContent, /Changed/);
    assert.match(root.textContent, /The header takes the project color\./);
    assert.deepEqual(tabs(root).map((one) => [one.textContent, one.ariaPressed]), [["Side by side", "true"], ["Before", "false"], ["After", "false"]]);
    assert.deepEqual(shown(root), ["Before", "After"]);
    assert.deepEqual(root.dessous("img").map((img) => [(img as unknown as { src: string }).src, (img as unknown as { alt: string }).alt]), [[PNG, "Home header, before"], [OTHER, "Home header, after"]]);
    tab(root, "After").click();
    assert.deepEqual(shown(root), ["After"]);
    assert.equal(tab(root, "After").ariaPressed, "true");
  });

  test("on a phone: one image at a time, Before first, and After shows the other", () => {
    const root = draw(pair, { phone: true });
    assert.deepEqual(tabs(root).map((one) => one.textContent), ["Before", "After"]);
    assert.ok(tabs(root).every((one) => one.dataset.taille === "grand"), "44px targets on a phone");
    assert.deepEqual(shown(root), ["Before"]);
    tab(root, "After").click();
    assert.deepEqual(shown(root), ["After"]);
  });

  test("a new screen shows its only image and says why; so does a removed one; neither has tabs", () => {
    const fresh = draw({ name: "Saved cards", note: "", before: null, after: { data: PNG } });
    assert.deepEqual(shown(fresh), ["After"]);
    assert.match(fresh.textContent, /New screen: there is no earlier image\./);
    assert.deepEqual(tabs(fresh), []);
    const gone = draw({ name: "Old banner", note: "", before: { data: PNG }, after: null }, { phone: true });
    assert.deepEqual(shown(gone), ["Before"]);
    assert.match(gone.textContent, /Removed screen: there is no new image\./);
  });

  test("an image that cannot be read says so with its reason; Try again only where the caller can read again", () => {
    let retries = 0;
    const screen = { name: "Card form", note: "", before: { error: "GitHub answered HTTP 500" }, after: { data: PNG } };
    const failed = draw(screen, { retry: () => void retries++ });
    assert.ok(failed.descendants().some((one) => one.textContent === IMAGE_FAILED));
    assert.ok(failed.descendants().some((one) => one.className === "changement-raison" && one.textContent === "GitHub answered HTTP 500"), "the reason is said in words, not only on hover");
    assert.equal(failed.ready(), false);
    failed.dessous("button").find((one) => one.textContent === RETRY)?.click();
    assert.equal(retries, 1);
    assert.equal(draw(screen).dessous("button").some((one) => one.textContent === RETRY), false);
  });

  test("an image whose data is not a picture fails the same way, and the caller is told", () => {
    const told: string[] = [];
    const root = draw(pair, { changed: (mode) => void told.push(mode) });
    root.dessous("img")[0]?.declencher("error");
    assert.match(root.textContent, /This image could not be read\.The image data is not a picture\./);
    assert.deepEqual(told, ["side"]);
  });

  test("ready once every image is loaded, the reference included; the caller is told of each", () => {
    const told: string[] = [];
    const root = draw({ ...pair, reference: { data: PNG } }, { changed: (mode) => void told.push(mode) });
    assert.deepEqual(shown(root), ["Before", "After", "Reference"]);
    tab(root, "Before").click();
    assert.deepEqual(shown(root), ["Before", "Reference"], "the reference stays beside the one shown");
    const images = root.dessous("img");
    images.slice(1).forEach((img) => img.declencher("load"));
    assert.equal(root.ready(), false);
    images[0]?.declencher("load");
    assert.equal(root.ready(), true);
    assert.deepEqual(told, ["before", "before", "before", "before"]);
  });

  test("names and notes are text: nothing is created", () => {
    const root = draw({ name: XSS, note: XSS, before: { error: XSS }, after: { data: PNG } });
    assert.equal(root.textContent.split(XSS).length, 4);
    assert.equal(root.dessous("img").length, 1);
  });
});

// The same element, as a list of what is drawn: tag, class, text of the leaves, what is hidden or pressed, the images.
const drawn = (one: Fake): unknown => [one.balise, one.className, one.hidden, one.ariaPressed, (one as unknown as { src?: string }).src ?? "", one.children.length === 0 ? one.textContent : one.children.map(drawn)];

describe("the design review and the card to look at show a screen change the same way", () => {
  const screen = { ...pair, build: null, reference: null, sample: null };
  const seen = { kind: "review", request: { kind: "review", pr: 7, head: "a".repeat(40), images: "b".repeat(64), change: "none" }, title: "t", asked: "", prUrl: "", reasons: "", screens: [screen] };

  for (const phone of [false, true]) {
    test(phone ? "on a phone" : "on a computer", async () => {
      const review = designReview(documentOfFakes, { project: { name: "p", accent: "" }, seen: seen as never, phone, send: async () => ({ sent: "" }) as never, retry: () => {}, openPr: () => {}, close: () => {} }) as unknown as Fake;
      const card = { ticket: 41, titre: "t", url: "", pr: 7, prUrl: "", hash: "c".repeat(64), said: "To look at: PR #7 merged", images: [] };
      const looks = setTheLooks(documentOfFakes, { cartes: [card], projet: `same-${phone}`, lire: async () => seen as never, ecarter: async () => ({ sent: "" }), remarquer: async () => ({ sent: "" }), brouillons: new Map(), telephone: phone }) as unknown as Fake;
      await new Promise((resolve) => setImmediate(resolve));
      const inReview = review.descendants().filter((one) => one.className === "changement-d-ecran");
      const inCard = looks.descendants().filter((one) => one.className === "changement-d-ecran");
      assert.equal(inReview.length, 1);
      assert.equal(inCard.length, 1);
      assert.deepEqual(drawn(inCard[0] as Fake), drawn(inReview[0] as Fake));
    });
  }
});

describe("nothing else of the view draws before and after", () => {
  const VUE = join(import.meta.dirname, "../../../src/vue");
  const OWN = join("components", "screen-change");
  const sources = (readdirSync(VUE, { recursive: true }) as string[]).filter((file) => /\.(js|ts)$/.test(file) && !file.endsWith(".d.ts") && !file.startsWith(OWN + sep) && !file.startsWith(OWN + "/"));

  test("a view that has a review's screens draws them through components/screen-change/, and no other names the captures Before and After", () => {
    const wrong = sources.flatMap((file) => {
      const text = readFileSync(join(VUE, file), "utf8");
      const name = relative(VUE, join(VUE, file)).split(sep).join("/");
      const problems = [];
      if (/\.screens\b/.test(text) && !text.includes("components/screen-change/screen-change.js")) problems.push(`${name} reads a review's screens: show each with screenChange (components/screen-change/screen-change.js)`);
      if (/(["'`])(Before|After)\1/.test(text)) problems.push(`${name} names a capture Before or After: draw it with screenChange (components/screen-change/screen-change.js)`);
      return problems;
    });
    assert.deepEqual(wrong, []);
  });
});
