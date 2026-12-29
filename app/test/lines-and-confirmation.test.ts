import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { confirmationOfAction } from "../src/vue/components/confirmation/confirmation.js";
import { lineError } from "../src/vue/components/line-error/line-error.js";
import { lineEmpty } from "../src/vue/components/line-empty/line-empty.js";
import { Fake } from "./helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };

describe("la ligne vide", () => {
  test("une seule ligne de texte, marquée data-ligne=vide, sa classe d'écran gardée comme crochet", () => {
    const line = lineEmpty(doc, "nothing here") as Fake;
    assert.equal(line.dataset.ligne, "vide");
    assert.equal(line.className, "vide");
    assert.equal(line.textContent, "nothing here");
    assert.equal(line.balise, "p");
  });

  test("elle prend la balise et la classe que l'écran lui donne", () => {
    const line = lineEmpty(doc, "provides nothing", { balise: "li", classe: "aucun" }) as Fake;
    assert.deepEqual([line.balise, line.className, line.dataset.ligne], ["li", "aucun", "vide"]);
  });
});

describe("la ligne d'erreur", () => {
  test("une ligne en clair, marquée data-ligne=erreur ; le détail n'est visible qu'au survol", () => {
    const line = lineError(doc, "History not reached.", "ssh: connect to host box port 22: refused") as Fake;
    assert.equal(line.dataset.ligne, "erreur");
    assert.equal(line.children[0]?.textContent, "History not reached.");
    assert.equal(line.textContent.includes("ssh"), false);
    line.children[1]!.children[0]!.declencher("focus");
    assert.ok(line.textContent.includes("connect to host box port 22: refused"));
  });

  test("sans détail, pas de survol ; sans phrase, la place reste en attente d'un échec", () => {
    assert.equal((lineError(doc, "unavailable") as Fake).childElementCount, 1);
    assert.equal((lineError(doc, "", "") as Fake).childElementCount, 0);
  });

  test("après un geste, la ligne est une alerte", () => {
    assert.equal((lineError(doc, "refused", "", { alerte: true }) as Fake).role, "alert");
    assert.equal((lineError(doc, "refused") as Fake).role, "");
  });
});

describe("la confirmation en ligne", () => {
  test("c'est un bloc de la page, jamais une fenêtre : ni <dialog>, ni role=dialog", () => {
    const confirmation = confirmationOfAction(doc, { titre: "stop?", prix: "3 cooks", oui: "yes", non: "no" }, { oui: () => {}, non: () => {} }) as Fake;
    assert.equal(confirmation.balise, "section");
    assert.equal(confirmation.className, "confirmation");
    assert.equal(confirmation.role, "");
    assert.equal([confirmation, ...confirmation.descendants()].some(({ balise }) => balise === "dialog"), false);
  });
});

describe("la lecture indisponible", () => {
  test("une ligne courte en clair ; le détail technique n'est dans le texte visible que survolé", () => {
    const detail = "connect to host box port 22: Connection refused";
    const reading = lineError(doc, "historique indisponible", detail) as Fake;
    assert.equal(reading.children[0]?.textContent, "historique indisponible");
    assert.equal(reading.textContent.includes("Connection refused"), false);
    reading.children[1]!.children[0]!.declencher("focus");
    assert.ok(reading.textContent.includes(detail));
  });

  test("sans détail, pas de survol", () => {
    assert.equal((lineError(doc, "historique indisponible", "") as Fake).childElementCount, 1);
  });
});

describe("la confirmation de geste", () => {
  const rendered = (price?: string | number | null) => confirmationOfAction(doc, { titre: "stop the kitchen", prix: price, oui: "yes", non: "no" }, { oui: () => {}, non: () => {} }) as Fake;
  const lines = (confirmation: Fake) => confirmation.children.filter(({ className }) => className === "prix");

  test("un geste qui coûte affiche son prix, en une seule ligne", () => {
    const confirmation = rendered("3 cooks running\nand their work is lost");
    assert.equal(lines(confirmation).length, 1);
    assert.equal(lines(confirmation)[0]?.textContent, "3 cooks running and their work is lost");
  });

  test("un geste sans coût n'affiche aucune ligne de prix", () => {
    for (const price of [undefined, null, 0, ""]) assert.equal(lines(rendered(price)).length, 0, String(price));
  });

  test("les deux réponses y sont, « oui » en recommandé", () => {
    const [, yes, not] = rendered().children;
    assert.equal(yes?.className, "recommande");
    assert.equal(not?.textContent, "no");
  });
});
