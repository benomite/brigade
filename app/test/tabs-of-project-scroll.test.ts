import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

const CSS = readFileSync(join(import.meta.dirname, "../src/vue/vue.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rules = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selectors: (m[1] ?? "").split(",").map((s) => s.trim()), body: m[2] ?? "" }));

describe("the project's tab row on a phone", () => {
  const row = rules.find((one) => one.selectors.includes("#onglets-du-projet"));

  test("the row shrinks and scrolls inside itself, so the Second tab never widens the page", () => {
    assert.ok(row, "rule of the tab row");
    assert.match(row.body, /flex:\s*0 1 auto/);
    assert.match(row.body, /min-width:\s*0/);
    assert.match(row.body, /overflow-x:\s*auto/);
  });
});
