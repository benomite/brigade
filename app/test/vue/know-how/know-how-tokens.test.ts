import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../../src/vue/know-how/know-how.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const design = readFileSync(new URL("../../../../docs/design.md", import.meta.url), "utf8");
const tokens = readFileSync(new URL("../../../src/vue/tokens.css", import.meta.url), "utf8");

// The tokens docs/design.md names: the new colors, plus the size, space and radius steps of the skin.
const named = new Set([...design.matchAll(/`(--[a-z-]+)`/g)].map(([, name]) => name));
const scale = (name: string) => /^--(taille|pas|rayon|radius|size|police)-/.test(name);

test("know-how.css names only tokens of docs/design.md", () => {
  const used = [...css.matchAll(/var\((--[a-z0-9-]+)/g)].map(([, name]) => name as string);
  assert.ok(used.length > 10);
  for (const name of used) {
    assert.ok(tokens.includes(`${name}:`), `${name} is not in tokens.css`);
    assert.ok(named.has(name) || scale(name), `${name} is an old token`);
  }
});

test("on a phone, the entry field is 16px and 44px high", () => {
  assert.match(css, /@media \(max-width: 720px\)[\s\S]*min-height: 44px[\s\S]*font-size: var\(--size-field\)/);
  assert.match(tokens, /--size-field: 16px;/);
});
