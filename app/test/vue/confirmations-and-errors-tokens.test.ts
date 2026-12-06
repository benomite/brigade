// The confirmation, the error line, the stale-rail line, the read-only line and the update banner take the design tokens (#5330):
// their sheets name none of the old surface, text and line tokens. Red (--rouge, --rouge-clair) stays for errors and removal.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const VUE = join(import.meta.dirname, "../../src/vue");
const SHEETS = ["components/confirmation/confirmation.css", "components/line-error/line-error.css", "rail-read-stale.css", "read-only/read-only.css", "update/banner.css"];
const OLD = ["--fond", "--barre", "--bandeau", "--carte", "--case", "--bouton", "--terminal", "--trait", "--trait-doux", "--trait-fort", "--texte", "--texte-doux", "--texte-terminal", "--discret", "--accent", "--attend", "--attend-trait", "--attend-trait-doux"];
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("these sheets name no old token", () => {
  for (const sheet of SHEETS) {
    const named = [...withoutComments(readFileSync(join(VUE, sheet), "utf8")).matchAll(/var\((--[a-z0-9-]+)\)/g)].map(([, name = ""]) => name);
    assert.deepEqual(named.filter((name) => OLD.includes(name)), [], sheet);
  }
});

test("vue.css keeps none of the rules these sheets own, and index.html links each sheet", () => {
  const css = withoutComments(readFileSync(join(VUE, "vue.css"), "utf8"));
  for (const selector of ["#nouvelle-version", "#alertes .lecture-seule", "#rail .fraicheur"]) assert.ok(!css.includes(selector), selector);
  const html = readFileSync(join(VUE, "index.html"), "utf8");
  for (const sheet of SHEETS) assert.ok(html.includes(`href="${sheet}"`), sheet);
});

test("on a phone, the confirmation's buttons are the 44px family and the stale line reads at 15px", () => {
  assert.match(readFileSync(join(VUE, "components/confirmation/confirmation.css"), "utf8"), /@media \(max-width: 720px\)[\s\S]*font-size: var\(--taille-intertitre\)/);
  assert.match(readFileSync(join(VUE, "rail-read-stale.css"), "utf8"), /@media \(max-width: 720px\)[\s\S]*font-size: var\(--taille-intertitre\)/);
});
