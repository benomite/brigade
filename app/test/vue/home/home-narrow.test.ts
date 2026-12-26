import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { holdFacts, type Drawable, type Facts } from "../../../src/facts.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../../src/projects/projects.ts";
import { Fake, FakeScreen, type Played, playTheVue, repos } from "../../helpers/false-vue.ts";

const A = "2026-10-21T10:04:12.000Z";
const PARADE = "parade";
const QUESTION = "One journal export per project, or a single one for all projects?";
const FIRST = "One per project: each project keeps its own file.";
const SECOND = "A single export, all projects together.";

const startup = (phone: boolean) => () => ({
  configuration: forTheBar({ chemin: "no projects file on this phone", projets: [{ nom: PARADE, dossier: "/tmp/parade" }] }, () => true),
  palette: PALETTE,
  exemple: EXAMPLE,
  rubriques: HEADINGS,
  gestes: {},
  calibrage: { modeles: MODELS, efforts: EFFORTS },
  ...(phone ? { telephone: { github: { compte: "chef" } } } : {}),
});

// #21 attend une décision de produit : une carte du chef avec sa question et ses deux choix, telle que son issue la pose
// sur GitHub (board/todo-github.ts).
const FACTS = {
  etat: "ouverte",
  lu: "2026-10-21T10:04:11.000Z",
  compteurs: { rail: 1, auTravail: 0, aLaPass: 0, attend: 1, livres24h: 0 },
  rail: [{ ticket: 21, etat: "en attente", titre: "L'export du journal", url: "https://github.com/chef/parade/issues/21", activite: null }],
  attend: [
    {
      ticket: 21,
      titre: "L'export du journal",
      url: "https://github.com/chef/parade/issues/21",
      chef: { sorte: "product", texte: `${QUESTION}\n- [resume] ${FIRST}\n- [resume] ${SECOND}\n\nThe site, the demo and the posts will all carry it.` },
    },
  ],
  stations: [],
} as unknown as Facts;
const EMPTY = { ...FACTS, compteurs: { ...FACTS.compteurs, attend: 0 }, attend: [] } as unknown as Facts;

const drawable = (facts: Facts): Drawable => holdFacts().recevoir({ projet: PARADE, demande: 0, a: A, sorties: [{ commande: "facts", texte: JSON.stringify(facts) }] });
function read(vue: Played, facts: Facts): void {
  const requests = vue.appels.filter(({ geste: action }) => action === "faits" || action === "relireBox");
  vue.dire("surFaits", { ...drawable(facts), demande: requests.at(-1)?.args[0] as number });
}

async function open(narrow: boolean, answers: Record<string, unknown> = {}, phone = narrow, screen = new FakeScreen(narrow)): Promise<Played> {
  const vue = await playTheVue({ demarrage: startup(phone), espace: () => [], machines: () => [], ...answers } as never, { ecran: screen });
  read(vue, FACTS);
  await repos();
  return vue;
}

const home = (vue: Played) => vue.element("tous");
const question = (vue: Played) => vue.element("question-ouverte");
const buttonsOf = (zone: Fake) => zone.dessous("button");
const touch = async (button: Fake | undefined): Promise<void> => {
  (button ?? assert.fail("no button")).click();
  await repos();
};
// The ticket's number on its TODO entry (#6432): a tap opens the question full screen.
const answerCard = (vue: Played) => buttonsOf(home(vue)).find((button) => button.textContent.startsWith("#21 "));
const choice = (vue: Played, text: string) => buttonsOf(question(vue)).find((button) => button.textContent.startsWith(text));

describe("on a phone and in a narrow window, the app opens on Home (#5323)", () => {
  for (const [where, phone] of [["the phone", true], ["a desktop window under 720px", false]] as const) {
    test(`${where}: cooks, what needs a human, its TODO with its choices, then the projects; no question is open (#6432)`, async () => {
      const vue = await open(true, {}, phone);
      assert.equal(home(vue).hidden, false);
      assert.equal(question(vue).hidden, true);
      const text = home(vue).textContent;
      assert.match(text, /No cook at work/);
      assert.match(text, /1 ticket needs a human/);
      assert.ok(text.indexOf("1 ticket needs a human") < text.indexOf("One journal export"), "the question comes after the head");
      assert.ok(text.indexOf("One journal export") < text.indexOf("All projects") || text.indexOf("One journal export") < text.lastIndexOf(PARADE), "the projects come last");
      assert.ok(answerCard(vue), "the ticket's number opens the question full screen");
      assert.match(text, new RegExp(`${PARADE}.*#21 L'export du journal`), "the card names its project and its ticket");
      assert.ok(buttonsOf(home(vue)).some((button) => button.textContent === FIRST), "the phone answers from Home, as the desktop does");
    });
  }

  test("the phone adds no project: no add button on its Home", async () => {
    const vue = await open(true);
    assert.equal(buttonsOf(home(vue)).some((button) => /add a project/i.test(button.textContent)), false);
  });

  test("wide, nothing changes: the first question is answered in place and no question screen exists", async () => {
    const vue = await open(false);
    assert.equal(question(vue).hidden, true);
    assert.equal(home(vue).hidden, false);
    assert.ok(buttonsOf(home(vue)).some((button) => button.textContent === FIRST));
  });
});

describe("a question opens full screen", () => {
  test("a tap opens it over Home, with its choices and its field; Back to Home returns", async () => {
    const vue = await open(true);
    await touch(answerCard(vue));
    assert.equal(question(vue).hidden, false);
    assert.equal(home(vue).hidden, true);
    assert.match(question(vue).textContent, new RegExp(`#21 · ${PARADE}`));
    assert.match(question(vue).textContent, /One journal export per project/);
    assert.ok(choice(vue, FIRST) && choice(vue, SECOND));
    assert.equal(question(vue).dessous("textarea").length, 1);
    await touch(buttonsOf(question(vue)).find((button) => button.textContent === "Back to Home"));
    assert.equal(question(vue).hidden, true);
    assert.equal(home(vue).hidden, false);
  });

  test("widening the window closes it onto the desktop's Home", async () => {
    const screen = new FakeScreen(true);
    const vue = await open(true, {}, true, screen);
    await touch(answerCard(vue));
    screen.changer(false);
    await repos();
    assert.equal(question(vue).hidden, true);
    assert.equal(home(vue).hidden, false);
  });
});

describe("answering from the full screen question", () => {
  test("a choice leaves once, says Sending then the sent record", async () => {
    let release: (value: unknown) => void = () => {};
    const vue = await open(true, { repondreCarte: () => new Promise((resolve) => (release = resolve)) });
    await touch(answerCard(vue));
    await touch(choice(vue, FIRST));
    assert.deepEqual(vue.dernier("repondreCarte"), [PARADE, 21, { question: QUESTION, choix: 1 }]);
    assert.match(question(vue).textContent, new RegExp(`Sending "${FIRST}"`));
    assert.equal(vue.appels.filter(({ geste }) => geste === "repondreCarte").length, 1);
    release({ repondue: true, dit: "answered", commentaire: 9001 });
    await repos();
    assert.doesNotMatch(question(vue).textContent, /Sending/);
    assert.match(question(vue).textContent, /Sent, waiting for the kitchen/);
    assert.equal(vue.appels.filter(({ geste }) => geste === "repondreCarte").length, 1);
  });

  test("a failure says Nothing was sent, keeps the answer, and Try again sends it once more", async () => {
    let calls = 0;
    const vue = await open(true, { repondreCarte: () => (++calls === 1 ? { refus: "GitHub refused", detail: "403" } : { repondue: true, dit: "answered", commentaire: 9002 }) });
    await touch(answerCard(vue));
    const field = question(vue).dessous("textarea")[0] ?? assert.fail("no field");
    field.value = "Both, one after the other";
    field.declencher("input");
    await touch(buttonsOf(question(vue)).find((button) => button.textContent.toLowerCase() === "send"));
    assert.match(question(vue).textContent, /Nothing was sent\. Your answer is still here\./);
    await touch(buttonsOf(question(vue)).find((button) => button.textContent === "Try again"));
    assert.equal(calls, 2);
    assert.deepEqual(vue.dernier("repondreCarte"), [PARADE, 21, { question: QUESTION, texte: "Both, one after the other" }]);
    assert.match(question(vue).textContent, /Sent, waiting for the kitchen/);
    assert.doesNotMatch(question(vue).textContent, /Nothing was sent/);
  });
});

describe("the skin, read: targets of 44px, body text of 15px, fields of 16px", () => {
  const read = (path: string) => readFileSync(join(import.meta.dirname, "../../../src/vue", path), "utf8");
  const narrowPart = (css: string) => css.slice(css.indexOf("@media (max-width: 720px)"));
  test("Home rows are 44px high and its text 15px", () => {
    const css = narrowPart(read("home/home.css"));
    assert.match(css, /#tous \.ligne \{[^}]*min-height: 44px/);
    assert.match(css, /#tous \{[^}]*font-size: var\(--taille-intertitre\)/);
  });
  test("the card's choices are 15px and its field 16px on a narrow window", () => {
    const css = narrowPart(read("components/card-todo/card-todo.css"));
    assert.match(css, /choix-carte[^{]*\{[^}]*font-size: var\(--taille-intertitre\)/);
    assert.match(css, /textarea \{[^}]*min-height: 44px;[^}]*font-size: var\(--size-field\)/);
    assert.match(read("tokens.css"), /--size-field: 16px/);
  });
  test("home.css and question.css name no old token", () => {
    const old = /var\(--(fond|bandeau|carte|case|trait|trait-doux|trait-fort|texte|texte-doux|discret|attend|bouton|barre|terminal)\)/;
    for (const file of ["home/home.css", "home/question.css"]) assert.doesNotMatch(read(file), old, file);
  });
});
