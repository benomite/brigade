// Le signe de l'app hors ligne : « offline since », et ce que le survol explique.
import assert from "node:assert/strict";
import { test } from "node:test";
import { signOutsideLine } from "../../../src/vue/rail/sign-outside-line.js";
import { Fake } from "../../helpers/false-vue.ts";

test("le signe hors ligne dit depuis quand, et le survol dit que la dernière lecture reste affichée", () => {
  const sign = signOutsideLine({ createElement: (tag: string) => new Fake(tag) }, "2026-11-09T09:41:00") as Fake;
  assert.equal(sign.balise, "p");
  assert.equal(sign.className, "hors-ligne");
  assert.match(sign.textContent, /^offline since \d{1,2}[:h]\d{2}/);
  assert.match(sign.title, /last state the app read/);
});
