import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const CSS = readFileSync(join(import.meta.dirname, "../../src/vue/vue.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const zIndexOf = (selector: string) => {
  const body = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((m) => (m[1] ?? "").split(",").map((s) => s.trim()).includes(selector))?.[2] ?? "";
  return Number(/z-index:\s*(\d+)/.exec(body)?.[1] ?? 0);
};

test("the notice (#avis), such as the one after removing a project, is drawn above the project's content (#contenu), never behind it: raise #avis's z-index in vue.css", () => {
  assert.ok(zIndexOf("#avis") > zIndexOf("#contenu"), `#avis z-index ${zIndexOf("#avis")}, #contenu z-index ${zIndexOf("#contenu")}`);
});
