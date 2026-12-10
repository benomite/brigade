// Ticket 4085 : `connexionDite` passe la `sorte` au bouton — « switch GitHub account » est un discret — mais le geste
// reste recommandé par défaut, et le recommandé l'emporte sur la sorte. Joué devant un faux document.
import assert from "node:assert/strict";
import { test } from "node:test";
import { connectionSaid } from "../../src/vue/addition-project/connection.js";
import { Fake } from "../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const action = { seConnecter() {}, ouvrirLaPage() {} };

function button(options: Parameters<typeof connectionSaid>[4]) {
  const block = new Fake("div");
  block.append(...(connectionSaid(doc, undefined, "switch", action, options) as Fake[]));
  return block.dessous("button").find((pose) => pose.textContent === "switch") ?? assert.fail("pas de bouton");
}

test("la sorte demandée dessine le bouton ; sans `recommande: false`, le geste reste recommandé", () => {
  assert.equal(button({ recommande: false, sorte: "discret" }).dataset.bouton, "discret");
  assert.equal(button({ sorte: "discret" }).dataset.bouton, "recommande");
});

test("un refus qui peut passer offre « Try again », qui relance la connexion ; sans `nouvelEssai`, aucun", () => {
  let launches = 0;
  const said = (connection: Parameters<typeof connectionSaid>[1]) => {
    const block = new Fake("div");
    block.append(...(connectionSaid(doc, connection, "sign in", { ...action, seConnecter: () => launches++ }) as Fake[]));
    return block.dessous("button").filter((pose) => pose.textContent === "Try again");
  };
  const [again] = said({ refus: "GitHub is not answering right now. Try again in a minute.", nouvelEssai: true, detail: "HTTP 503" });
  assert.ok(again, "pas de bouton Try again");
  assert.deepEqual(said({ refus: "The GitHub CLI is not installed." }), []);
});
