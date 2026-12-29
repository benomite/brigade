import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { folded } from "../src/vue/components/folded/folded.js";
import { created } from "../src/vue/components/element/element.js";
import { sentence } from "../src/vue/components/sentence/sentence.js";
import { recommendationOf } from "../src/vue/recommendation/recommendation.js";
import { Fake } from "./helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
type Details = Fake & { open: boolean };

describe("le bloc replié", () => {
  test("fermé par défaut, sa ligne dit son titre et son résumé, et sa bascule le dit à la vue", () => {
    const seen: boolean[] = [];
    const block = folded(doc, { titre: "History", resume: "3 entries", aide: "what it is", basculer: (opened) => seen.push(opened) }, [created(doc, "p", "body")]) as Details;
    const head = block.children[0]!;
    assert.equal(block.open, false);
    assert.equal(head.title, "what it is");
    assert.deepEqual(head.children.map(({ textContent }) => textContent), ["History", "3 entries"]);
    assert.equal(head.children[1]?.className, "resume");
    assert.equal(block.children[1]?.textContent, "body");
    block.open = true;
    block.declencher("toggle");
    assert.deepEqual(seen, [true]);
  });

  test("ouvert quand la vue l'a laissé ouvert", () => {
    assert.equal((folded(doc, { titre: "History", resume: "", ouvert: true }, []) as Details).open, true);
  });
});

describe("l'élément créé", () => {
  test("sa balise, son texte et sa classe, quand ils sont dits", () => {
    const plain = created(doc, "p") as Fake;
    assert.deepEqual([plain.balise, plain.textContent, plain.className], ["p", "", ""]);
    const said = created(doc, "p", "hello", "signal") as Fake;
    assert.deepEqual([said.textContent, said.className], ["hello", "signal"]);
  });
});

describe("la phrase", () => {
  test("ses mots entre accents graves sont posés en code", () => {
    const line = sentence(doc, "p", "run `fire` now") as Fake;
    assert.deepEqual(line.children.map(({ balise, textContent }) => [balise, textContent]), [["code", "fire"]]);
    assert.equal(line.children[0]?.className, "mono");
    assert.equal(line.textContent, "run fire now");
  });
});

describe("la réponse recommandée d'une carte", () => {
  const choice = [{ texte: "first" }, { texte: "second" }];

  test("sans mot sur sa recommandation, c'est son premier choix", () => {
    assert.deepEqual(recommendationOf({ question: "which?", choix: choice }), { rang: 1, texte: "first", pourquoi: null });
  });

  test("avec un rang et ses raisons, c'est ce choix, et pourquoi", () => {
    assert.deepEqual(recommendationOf({ question: "which?", choix: choice, recommandation: { rang: 2, pourquoi: "cheaper" } }), { rang: 2, texte: "second", pourquoi: "cheaper" });
  });

  test("nulle sans question, quand la carte n'en recommande aucune, ou hors de ses choix", () => {
    assert.equal(recommendationOf({ question: null, choix: choice }), null);
    assert.equal(recommendationOf({ question: "which?", choix: choice, recommandation: null }), null);
    assert.equal(recommendationOf({ question: "which?", choix: choice, recommandation: { rang: 3, pourquoi: "" } }), null);
  });
});
