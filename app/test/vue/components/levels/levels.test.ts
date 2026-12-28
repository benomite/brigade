import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { LEVELS, LEVELS_SAID, levelOf } from "../../../../src/vue/components/levels/levels.js";
import { Fake } from "../../../helpers/false-vue.ts";

const doc = { createElement: (balise: string) => new Fake(balise) };
const VUE = join(import.meta.dirname, "../../../../src/vue");

function requests(): Map<string, string[]> {
  const rendered = new Map<string, string[]>();
  const read = (folder: string) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) read(path);
      else if (entry.name.endsWith(".js") && entry.name !== "levels.js") {
        for (const [, keyOf, keySection] of readFileSync(path, "utf8").matchAll(/(?:levelOf\([^,()]+|avecNiveau\(\w+\([^()]*\)),\s*"([^"]+)"\)|context\.niveau\("([^"]+)"\)/g)) { const key = keyOf ?? keySection ?? ""; rendered.set(key, [...(rendered.get(key) ?? []), entry.name]); }
      }
    }
  };
  read(VUE);
  return rendered;
}

describe("le niveau de chaque réglage montré", () => {
  test("les trois niveaux, dits par trois étiquettes", () => {
    assert.deepEqual(Object.values(LEVELS_SAID).map(({ libelle: wording }) => wording), ["project", "this computer", "you"]);
  });

  test("dossier et connexion à Claude sont de la machine ; couleurs et sigle de toi", () => {
    for (const key of ["dossier", "claude"]) assert.equal(LEVELS[key], "machine", key);
    for (const key of ["couleurs", "sigle"]) assert.equal(LEVELS[key], "you", key);
    assert.equal(LEVELS["barre-de-menus"], "you");
  });

  test("un réglage que la table ne connaît pas ne se rend pas", () => {
    assert.throws(() => levelOf(doc, "inconnu"), /no level/);
  });

  test("chaque niveau demandé par la vue est dans la table, et chaque ligne de la table est montrée", () => {
    const views = requests();
    for (const [key, or] of views) assert.ok(LEVELS[key], `"${key}" est montré (${or.join(", ")}) sans niveau dans la table`);
    for (const key of Object.keys(LEVELS)) assert.ok(views.has(key), `"${key}" est dans la table mais n'est montré nulle part`);
  });
});
