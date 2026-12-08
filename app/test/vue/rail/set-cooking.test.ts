// La ligne d'alerte de Rail : rien quand la station ne dit rien, une alerte qui ouvre Stations quand son accès au dépôt est refusé.
import assert from "node:assert/strict";
import { test } from "node:test";
import { setCooking } from "../../../src/vue/rail/set-cooking.js";
import { Fake } from "../../helpers/false-vue.ts";

const document = { createElement: (tag: string) => new Fake(tag) };

test("sans rien lu du projet, la ligne est cachée et vide", () => {
  const alertOfKitchen = new Fake("div");
  alertOfKitchen.hidden = false;
  alertOfKitchen.append(new Fake("p"));
  setCooking({ document, alertOfKitchen: alertOfKitchen as never, open: () => assert.fail("rien à ouvrir") }, undefined);
  assert.equal(alertOfKitchen.hidden, true);
  assert.deepEqual(alertOfKitchen.children, []);
});

test("un refus de la station pose l'alerte, visible, et son geste ouvre Stations", () => {
  const alertOfKitchen = new Fake("div");
  alertOfKitchen.hidden = true;
  let opened = 0;
  setCooking({ document, alertOfKitchen: alertOfKitchen as never, open: () => void (opened += 1) }, { acces: { raison: "The station cannot read acme/kitchen." } });
  assert.equal(alertOfKitchen.hidden, false);
  assert.equal(alertOfKitchen.children.length, 1);
  assert.match(alertOfKitchen.dessous("span")[0]?.textContent ?? "", /cannot read acme\/kitchen/);
  alertOfKitchen.dessous("button")[0]?.click();
  assert.equal(opened, 1);
});
