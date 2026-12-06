// The 480px ticket sheet (#5284, spec 7.2): a click on a card's title opens it, in the order of the spec, with what GitHub
// said when it opened; Esc gives the keyboard back to the card; a failed reading says so and its retry reads again. Fictional
// data; the view is played before a false document (helpers/false-vue.ts).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { holdFacts, type Facts } from "../../../src/facts.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../../src/projects/projects.ts";
import type { Details } from "../../../src/details-github.ts";
import { FakeScreen, type Fake, type Played, playTheVue, repos } from "../../helpers/false-vue.ts";

const PROJECT = "orchard";
const startup = () => ({
  configuration: forTheBar({ chemin: "/tmp/app.json", projets: [{ nom: PROJECT, dossier: "/tmp/orchard" }] }, () => true),
  palette: PALETTE,
  exemple: EXAMPLE,
  rubriques: HEADINGS,
  gestes: {},
  calibrage: { modeles: MODELS, efforts: EFFORTS },
});
const FACTS: Facts = {
  etat: "ouverte", lu: "2026-12-01T10:00:00.000Z",
  compteurs: { rail: 1, auTravail: 1, aLaPass: 0, attend: 0, livres24h: 0 },
  attend: [],
  kitchenBoard: {
    columns: (["backlog", "ready", "cooking", "pass", "parked", "served"] as const).map((key) => ({
      key, title: key === "cooking" ? "Cooking" : key,
      cards: key === "cooking" ? [{ ticket: 14, title: "Pick the apples before the frost", url: "https://github.com/acme/orchard/issues/14", tries: 1, durationMs: 25 * 60_000, epic: 9, waitsFor: [12], pr: { number: 40, url: "https://github.com/acme/orchard/pull/40" }, lines: { added: 12, removed: 3 }, fact: { text: "Try 2 of 3" } }] : [],
    })),
  },
};
const DETAILS: Details = {
  history: [{ event: "filed", at: "2026-11-30T09:00:00.000Z" }, { event: "taken", at: "2026-11-30T09:10:00.000Z" }, { event: "sent back", at: "2026-11-30T11:00:00.000Z", try: 1 }],
  asks: "The orchard gate opens at dawn.",
  done: "Added the gate timer.",
  refusal: "The timer ignores the winter hours.",
};

async function open(read: () => Promise<Details>, screen?: FakeScreen): Promise<{ vue: Played; voucher: Fake; sheet: Fake }> {
  const vue = await playTheVue({
    demarrage: startup,
    espace: () => [],
    gestesDeFiche: () => [{ id: "issue", libelle: "Open on GitHub", prix: null }, { id: "second", libelle: "Ask the second", prix: null }],
    lireDetailsDeFiche: read,
  }, screen === undefined ? {} : { ecran: screen });
  (vue.element("projets").children.at(1) ?? assert.fail("no entry")).click();
  await repos();
  vue.dire("surFaits", { ...holdFacts().recevoir({ projet: PROJECT, demande: 0, a: FACTS.lu, publieLe: FACTS.lu, sorties: [{ commande: "facts", texte: JSON.stringify(FACTS) }] } as never), demande: vue.dernier("faits")[0] as number });
  const voucher = vue.element("rail").dessous("li").find(({ dataset }) => dataset.ticket === "14") ?? assert.fail("no card #14");
  titleOf(voucher).click();
  await repos();
  return { vue, voucher: titleOf(voucher), sheet: vue.element("feuille") };
}
const titleOf = (card: Fake) => card.dessous("button").find(({ className }) => className === "board-card-title") ?? assert.fail("no title");
const texts = (sheet: Fake, tag: string) => sheet.dessous(tag).map(({ textContent }) => textContent);

describe("the ticket sheet", () => {
  test("a click on the title opens it, in the order of the spec", async () => {
    const { sheet } = await open(async () => DETAILS);
    assert.equal(sheet.hidden, false);
    assert.equal(sheet.children[0]?.children[0]?.textContent, PROJECT);
    assert.deepEqual(sheet.children.slice(1, 4).map(({ textContent }) => textContent), ["#14 · Cooking", "Pick the apples before the frost", "Try 2 of 3"]);
    assert.deepEqual(sheet.dessous("dl")[0]?.children.map((row) => row.children.map(({ textContent }) => textContent)), [["time", "25 min"], ["tries", "1 of 3"], ["epic", "#9"], ["PR", "#40, +12 \u22123"], ["waits for", "#12"]]);
    assert.deepEqual(texts(sheet, "h4"), ["Latest refusal", "What it asks", "What was done", "History"]);
    assert.deepEqual(texts(sheet, "button").filter((text) => /GitHub|second/.test(text)), ["Open on GitHub", "Ask the second"]);
    const order = ["Latest refusal", "What it asks", "What was done", "History", "Open on GitHub"].map((word) => sheet.textContent.indexOf(word));
    assert.deepEqual(order, order.toSorted((a, b) => a - b));
  });

  test("the history holds only dated facts", async () => {
    const { sheet } = await open(async () => DETAILS);
    assert.deepEqual(texts(sheet, "li").filter((text) => /^\d{4}-/.test(text)), ["2026-11-30 09:00 · filed", "2026-11-30 09:10 · taken by a cook", "2026-11-30 11:00 · sent back, try 1"]);
    assert.ok(texts(sheet, "ol").every((text) => /^(\d{4}-\d\d-\d\d \d\d:\d\d · [a-z ,0-9]+)+$/.test(text)));
  });

  test("Esc closes it and puts focus back on the card; so does the close button", async () => {
    const { vue, voucher, sheet } = await open(async () => DETAILS);
    const before = voucher.focalise;
    sheet.declencher("keydown", { key: "Escape" });
    assert.equal(sheet.hidden, true);
    assert.equal(voucher.focalise, before + 1);
    voucher.click();
    await repos();
    assert.equal(sheet.hidden, false);
    (sheet.dessous("button").find(({ className }) => className === "fermer") ?? assert.fail("no close button")).click();
    assert.equal(vue.element("feuille").hidden, true);
    assert.equal(voucher.focalise, before + 2);
  });

  test("a redraw of the board while it is open: Esc puts focus on the new card of the same ticket", async () => {
    const { vue, voucher, sheet } = await open(async () => DETAILS);
    const demand = vue.dernier("faits")[0] as number;
    vue.dire("surFaits", { ...holdFacts().recevoir({ projet: PROJECT, demande: 0, a: FACTS.lu, publieLe: FACTS.lu, sorties: [{ commande: "facts", texte: JSON.stringify(FACTS) }] } as never), demande: demand });
    const fresh = titleOf(vue.element("rail").dessous("li").find(({ dataset }) => dataset.ticket === "14") ?? assert.fail("no card #14"));
    assert.notEqual(fresh, voucher);
    const [old, now] = [voucher.focalise, fresh.focalise];
    sheet.declencher("keydown", { key: "Escape" });
    assert.equal(fresh.focalise, now + 1);
    assert.equal(voucher.focalise, old);
  });

  test("a failed reading says so, keeps what the board knows, and its retry reads again", async () => {
    let calls = 0;
    const { vue, sheet } = await open(async () => (++calls === 1 ? { sans: "not read: GitHub answered HTTP 502 to /repos/acme/orchard/issues/14" } : DETAILS));
    assert.match(sheet.textContent, /The rest could not be read: GitHub answered HTTP 502/);
    assert.match(sheet.textContent, /Pick the apples before the frost/);
    assert.ok(!texts(sheet, "h4").includes("History"));
    (sheet.dessous("button").find(({ textContent }) => textContent === "Try again") ?? assert.fail("no retry")).click();
    await repos();
    assert.equal(calls, 2);
    assert.equal(vue.appels.filter(({ geste }) => geste === "lireDetailsDeFiche").length, 2);
    assert.deepEqual(texts(sheet, "h4"), ["Latest refusal", "What it asks", "What was done", "History"]);
  });

  test("a reading that throws is a failed reading too", async () => {
    const { sheet } = await open(async () => { throw new Error("offline"); });
    assert.match(sheet.textContent, /The rest could not be read: offline/);
  });
});

describe("the sheet on a narrow window or a phone (spec 7.2, 7.6)", () => {
  const css = (file: string) => readFileSync(join(import.meta.dirname, "../../../src/vue", file), "utf8");

  test("it is full screen: the skin has the same 720px threshold as the page, with no 480px width inside it", () => {
    const narrow = /@media \(max-width: 720px\) \{([\s\S]*)\}\s*$/.exec(css("sheet/sheet.css"))?.[1] ?? assert.fail("no narrow rule");
    assert.match(narrow, /#feuille \{[^}]*left: 0;[^}]*width: auto;/);
    assert.doesNotMatch(narrow, /480px/);
    assert.match(css("sheet/sheet.css"), /^#feuille \{[^}]*width: 480px;/m);
    assert.match(narrow, /font-size: var\(--taille-intertitre\)/);
    assert.match(narrow, /\.fermer \{[^}]*min-height: 44px;/);
  });

  test("the way back says so, closes the sheet and gives focus back to the card; Ask the second is not offered", async () => {
    const { vue, voucher, sheet } = await open(async () => DETAILS, new FakeScreen(true));
    const back = sheet.dessous("button").find(({ className }) => className === "fermer") ?? assert.fail("no back button");
    assert.equal(back.textContent, "Back to the project");
    assert.deepEqual(texts(sheet, "button").filter((text) => /GitHub|second/.test(text)), ["Open on GitHub"]);
    const before = voucher.focalise;
    back.click();
    assert.equal(vue.element("feuille").hidden, true);
    assert.equal(voucher.focalise, before + 1);
  });

  test("on a wide window it stays the panel: `close` and Ask the second", async () => {
    const { sheet } = await open(async () => DETAILS, new FakeScreen(false));
    assert.equal((sheet.dessous("button").find(({ className }) => className === "fermer") ?? assert.fail("no close")).textContent, "close");
    assert.ok(texts(sheet, "button").includes("Ask the second"));
  });

  test("a window that narrows while it is open turns it into the full-screen sheet", async () => {
    const screen = new FakeScreen(false);
    const { sheet } = await open(async () => DETAILS, screen);
    screen.changer(true);
    await repos();
    assert.equal((sheet.dessous("button").find(({ className }) => className === "fermer") ?? assert.fail("no back")).textContent, "Back to the project");
  });
});

describe("the old sheet is gone", () => {
  test("no `#fiche` panel in the page, the skin or the view", () => {
    const src = join(import.meta.dirname, "../../../src/vue");
    for (const file of ["index.html", "vue.css", "vue.js"]) {
      const text = readFileSync(join(src, file), "utf8");
      assert.ok(!/id="fiche"|#fiche[^-]|element\("fiche"\)|function renderCardDetails/.test(text), file);
    }
    assert.ok(readdirSync(join(src, "sheet")).includes("sheet.js"));
  });
});
