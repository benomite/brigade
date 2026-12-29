import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { hover } from "../src/vue/components/hover/hover.js";
import { Fake } from "./helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const HELP = "the pass merges what it judges green";

describe("le survol", () => {
  test("sans survol, rien du texte n'est visible ; au survol et au focus il l'est ; à la sortie il part", () => {
    const help = hover(doc, HELP) as Fake;
    const icon = help.children[0]!;
    assert.doesNotMatch(help.textContent, /pass/);
    icon.declencher("mouseenter");
    assert.ok(help.textContent.includes(HELP));
    icon.declencher("mouseleave");
    assert.equal(help.textContent.includes(HELP), false);
    icon.declencher("focus");
    assert.ok(help.textContent.includes(HELP));
    assert.equal((help.children[1] as { role?: string }).role, "tooltip");
    icon.declencher("blur");
    assert.equal(help.textContent.includes(HELP), false);
  });

  test("le texte est le nom accessible de l'icône, et Échap le ferme", () => {
    const help = hover(doc, HELP) as Fake;
    assert.equal((help.children[0] as { ariaLabel?: string }).ariaLabel, HELP);
    help.children[0]!.declencher("focus");
    help.declencher("keydown", { key: "Escape" });
    assert.equal(help.textContent.includes(HELP), false);
  });
});
