// #5327: the Agents tab's stylesheet names only tokens that docs/design.md names, and gives a line a 44px target on the phone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const css = readFileSync(new URL("../../src/vue/agents/agents.css", import.meta.url), "utf8");
const design = readFileSync(new URL("../../../docs/design.md", import.meta.url), "utf8");
const code = css.replace(/\/\*[\s\S]*?\*\//g, "");

// design.md names the families `--pas-*` and `--taille-*`, and each other token by its own name.
const named = (token: string) => /^--(pas|taille)-/.test(token) || design.includes(`\`${token}\``);

test("agents.css names no old token, only tokens named in docs/design.md", () => {
  const used = [...new Set([...code.matchAll(/var\((--[a-z0-9-]+)/g)].map(([, token = ""]) => token))];
  assert.ok(used.length > 0);
  assert.deepEqual(used.filter((token) => !named(token)), []);
});

test("on the phone a line of the Agents tab is at least 44px high, in 15px text", () => {
  const phone = /@media \(max-width: 720px\)\s*\{([\s\S]*)\}\s*$/.exec(code)?.[1] ?? "";
  assert.match(phone, /min-height:\s*44px/);
  assert.match(phone, /font-size:\s*var\(--taille-intertitre\)/);
});
