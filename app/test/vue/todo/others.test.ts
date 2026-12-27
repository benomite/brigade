// « Awaiting others » (#2985) : les cartes qui attendent un autre humain du projet, repliées sous leur nombre à côté de
// l'entrée « TODO (N) », hors des colonnes — TODO n'est pas une colonne (#3458) ; dépliées, chacune dit qui elle attend, et
// s'ouvre et se répond comme une carte de TODO (#3071 : l'assignation ne retient personne). Rien n'attend un autre humain :
// la section n'est pas là. Le même bloc est sur un écran étroit — le téléphone.
// La vue est jouée telle qu'elle est (helpers/false-vue.ts), sur les faits que le process principal range (facts.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { forTheBar } from "../../../src/bar.ts";
import { EXAMPLE } from "../../../src/config.ts";
import { PALETTE } from "../../../src/colors.ts";
import { holdFacts, type Facts } from "../../../src/facts.ts";
import { HEADINGS } from "../../../src/tabs.ts";
import { EFFORTS, MODELS } from "../../../src/projects/projects.ts";
import { FakeScreen, type Fake, type Played, playTheVue, repos } from "../../helpers/false-vue.ts";

const A = "2026-11-09T10:04:12.000Z";
const PARADE = "parade";
const issue = (ticket: number) => `https://github.com/chef/parade/issues/${ticket}`;
const startup = () => ({
  configuration: forTheBar({ chemin: "/tmp/app.json", projets: [{ nom: PARADE, dossier: "/tmp/parade" }] }, () => true),
  palette: PALETTE,
  exemple: EXAMPLE,
  rubriques: HEADINGS,
  gestes: {},
  calibrage: { modeles: MODELS, efforts: EFFORTS },
  });

// Une carte du chef lue de GitHub (board/todo-github.ts) : sa question, puis un choix par ligne.
const CARD = (question: string) => ({ sorte: "product", texte: `${question}\n- [resume] Yes.\n- [resume] No.` });

// #12 attend le compte connecté ; #22, mis de côté sur le rail, attend bob ; #23 attend le chef et carol.
const FACTS: Facts = {
  etat: "ouverte",
  lu: "2026-11-09T10:04:11.000Z",
  compteurs: { rail: 2, auTravail: 0, aLaPass: 0, attend: 1, livres24h: 0 },
  
  attend: [{ ticket: 12, titre: "Validation SIRET", url: issue(12), chef: { sorte: "product-question", texte: "Accept spaces in a SIRET?" } }],
  attendAutres: [
    { ticket: 22, titre: "Drop the importer", url: issue(22), chef: CARD("Drop the legacy importer?"), qui: ["bob"] },
    { ticket: 23, titre: "Open the beta", url: issue(23), chef: CARD("Open the beta to everyone?"), qui: ["benomite", "carol"] },
  ],
};

async function open({ etroit: narrow, faits: facts = FACTS }: { etroit: boolean; faits?: Facts }): Promise<Played> {
  const vue = await playTheVue({ demarrage: startup, espace: () => [], machines: () => [], readLook: async () => ({ refused: "not in this test" }) } as never, { ecran: new FakeScreen(narrow) });
  (vue.element("projets").children.at(1) ?? assert.fail("pas de case pour parade")).click();
  await repos();
  receive(vue, facts);
  return vue;
}
function receive(vue: Played, facts: Facts) {
  const receivedOne = holdFacts().recevoir({ projet: PARADE, demande: 0, a: A, sorties: [{ commande: "facts", texte: JSON.stringify(facts) }] });
  vue.dire("surFaits", { ...receivedOne, demande: vue.dernier("faits")[0] as number });
}

// « Awaiting others » n'attend pas le chef : il est à côté de son TODO, sous les colonnes, pas dedans (#4238).
const todo = (vue: Played) => vue.element("rail").dessous("div").find(({ className }) => className === "a-cote-du-todo") ?? assert.fail("pas de bloc à côté du TODO");
const withoutTodo = (vue: Played) => vue.element("rail").dessous("div").find(({ className }) => className === "a-cote-du-todo");
const foldOf = (column: Fake) => column.children.find((child) => child.balise === "details");
const opened = (fold: Fake) => (fold as unknown as { open?: boolean }).open === true;
function unfold(fold: Fake) {
  (fold as unknown as { open: boolean }).open = true;
  fold.declencher("toggle");
}

describe("« Awaiting others » sous les colonnes, hors d'elles (#2985, #3458)", () => {
  for (const narrow of [false, true]) {
    test(`${narrow ? "écran étroit" : "écran large"} : une carte d'autrui porte sa question, ses choix et le champ de réponse de TODO, et s'ouvre d'un clic (#3071)`, async () => {
      const vue = await open({ etroit: narrow });
      const fold = foldOf(todo(vue)) ?? assert.fail("pas de « Awaiting others »");
      unfold(fold);
      const card = fold.dessous("li").find((li) => li.className.split(" ").includes("board-card") && li.dataset.ticket === "22") ?? assert.fail("pas de carte de TODO sur #22");
      assert.deepEqual(card.dessous("button").filter((b) => b.className === "choix").map((b) => b.textContent), ["Yes.", "No."]);
      assert.equal(card.dessous("textarea").length, 1);
      assert.equal(vue.element("feuille").hidden, true);
      (card.dessous("button").find((b) => b.className.includes("board-card-title")) ?? assert.fail("pas de titre")).click();
      assert.equal(vue.element("feuille").hidden, false);
    });
  }

  test("aucune carte sous le rail : #22, mise de côté, n'est que dans « Awaiting others »", async () => {
    const vue = await open({ etroit: false });
    assert.equal(vue.element("rail").textContent.includes("outside the columns"), false);
    const fold = foldOf(todo(vue)) ?? assert.fail("pas de « Awaiting others »");
    const slips = vue.element("rail").dessous("li").filter((li) => li.className.split(" ").includes("board-card") && !fold.dessous("li").includes(li)).map((li) => li.children[0]?.children[0]?.textContent);
    assert.equal(slips.includes("#22"), false);
  });

  test("déplié, il le reste à la lecture suivante", async () => {
    const vue = await open({ etroit: false });
    unfold(foldOf(todo(vue)) ?? assert.fail("pas de « Awaiting others »"));
    receive(vue, FACTS);
    assert.equal(opened(foldOf(todo(vue)) ?? assert.fail("pas de « Awaiting others »")), true);
  });

  test("rien n'attend un autre humain : pas de « Awaiting others », le bloc absent quand il est vide", async () => {
    const { attendAutres: _, ...without } = FACTS;
    assert.equal(withoutTodo(await open({ etroit: false, faits: without })), undefined);
    const only = await open({ etroit: true, faits: { ...FACTS, attend: [], compteurs: { ...FACTS.compteurs, attend: 0 } } });
    assert.equal(foldOf(todo(only))?.children[0]?.textContent, "Awaiting others (2)");
    assert.equal(withoutTodo(await open({ etroit: true, faits: { ...without, attend: [] } })), undefined);
  });
});

describe("the cards to look at sit at the top, right under the TODO, folded (#6427)", () => {
  const LOOK = { ticket: 41, titre: "Recolor the Home header", url: issue(41), pr: 70, prUrl: "https://github.com/chef/parade/pull/70", hash: "a".repeat(64), said: "To look at: PR #70 merged", images: [] };
  for (const narrow of [false, true]) {
    test(`${narrow ? "écran étroit" : "écran large"} : one folded line, after the TODO and before the columns`, async () => {
      const vue = await open({ etroit: narrow, faits: { ...FACTS, toLookAt: [LOOK] } });
      const rail = vue.element("rail");
      const look = rail.dessous("details").find(({ className }) => className.includes("a-regarder")) ?? assert.fail("no cards to look at");
      assert.equal(opened(look), false);
      assert.equal(look.children[0]?.textContent, "1 change merged — look at it when you want; nothing waits for you");
      const [todoBlock, afterIt] = rail.children.filter((one) => one.className === "avis-du-todo" || one === look);
      assert.equal(todoBlock?.className, "avis-du-todo");
      assert.equal(afterIt, look, "right under the TODO");
      const all = rail.descendants();
      assert.ok(all.indexOf(look) < all.findIndex((one) => one.className.includes("board-card")), "above the columns");
      assert.equal(withoutTodo(vue)?.dessous("details").includes(look) ?? false, false, "not in the block under the columns");
    });
  }
  test("no card to look at, nothing shown", async () => {
    const vue = await open({ etroit: false });
    assert.equal(vue.element("rail").dessous("details").some(({ className }) => className.includes("a-regarder")), false);
  });
});
