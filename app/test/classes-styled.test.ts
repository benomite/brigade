// Every class a screen sets has a rule in the app's CSS (#4817). The epic #4797 dropped 1,860 lines
// of CSS that the kept screens still used — their class names are written in JS, so a search for them
// found nothing — and the home and the board came out unstyled. A class set in the view with no
// `.class` selector in any .css fails here, so the next removal cannot drop a rule silently.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const VUE = join(import.meta.dirname, "../src/vue");
const files = (readdirSync(VUE, { recursive: true }) as string[]).map((file) => join(VUE, file));

// Set today with no rule of their own (markers, or styled through their parent). A new entry is a
// choice made on purpose: a class with no rule styles nothing. Checked in #4817: the 82 capture screens that
// still load are pixel-identical to app 1.2.4's whole CSS with these 25 unstyled; the 1.2.4 rules of
// etat-connecte, compte-connecte, compte-carte, aide and ajout-de-station hang under containers
// (.compte-du-premier, .confiance, #toutes-les-stations) that no kept screen builds any more.
const WITHOUT_RULE = new Set([
  "etat-connecte", "compte-connecte", "changer-de-compte", "compte-carte", "recherche", "aide", "enregistre",
  "sur-github", "en-cours", "ouvrir-la-pr", "ajout-de-projet", "refus-action",
  "kanban-de-la-cuisine", "editer", "retirer", "…", "geste-copie", "demander", "dite",
  "ajout-de-station", "resolue-entre-temps",
]);

const SETS = /(?:className|\.class)\s*=\s*(["'`])([^"'`$]*)\1|classList\.(?:add|toggle)\(\s*(["'`])([^"'`$]*)\3|\bclass=\\?"([^"$\\]*)\\?"|\b(?:classed|block)\(\w+, "[a-z0-9]+", (?:.*, )?"([^"$]*)"\);/g;

test("each class the view sets has a rule in the CSS", () => {
  const css = files
    .filter((file) => file.endsWith(".css"))
    .map((file) => readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""))
    .join("\n");
  const styled = new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]));
  const set = new Map<string, string>();
  for (const file of files.filter((name) => /\.(js|ts)$/.test(name) && !name.endsWith(".d.ts"))) {
    for (const match of readFileSync(file, "utf8").matchAll(SETS)) {
      for (const name of (match[2] ?? match[4] ?? match[5] ?? match[6] ?? "").split(/\s+/).filter(Boolean)) if (!set.has(name)) set.set(name, file);
    }
  }
  assert.ok(set.size > 100, "the scan finds the classes of the view");
  const missing = [...set].filter(([name]) => !styled.has(name) && !WITHOUT_RULE.has(name)).map(([name, file]) => `.${name} (${file.slice(VUE.length + 1)})`);
  assert.deepEqual(missing, [], "classes set with no rule in any .css");
  const stale = [...WITHOUT_RULE].filter((name) => styled.has(name));
  assert.deepEqual(stale, [], "classes that have a rule now: take them off the list");
});
