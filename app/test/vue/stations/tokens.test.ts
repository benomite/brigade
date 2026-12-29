import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const VUE = join(import.meta.dirname, "../../../src/vue");
const FOLDERS = ["stations", "projects-served", "project/stations"];
const OLD = /var\(--(?:terminal|barre|fond|bandeau|carte|case|trait|trait-doux|trait-fort|texte|texte-doux|texte-terminal|discret|attend[a-z-]*|bouton|rayon-carte)\)/g;

const sheets = FOLDERS.flatMap((folder) => readdirSync(join(VUE, folder)).filter((name) => name.endsWith(".css")).map((name) => join(folder, name)));

test("the CSS of the Stations tab names no old token", () => {
  assert.ok(sheets.length >= 5, sheets.join(", "));
  for (const sheet of sheets) assert.deepEqual(readFileSync(join(VUE, sheet), "utf8").match(OLD) ?? [], [], sheet);
});

test("the interface text of the Stations tab has no em dash", () => {
  for (const folder of FOLDERS)
    for (const name of readdirSync(join(VUE, folder)).filter((file) => file.endsWith(".js"))) {
      const text = readFileSync(join(VUE, folder, name), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
      const written = text.split("\n").filter((line) => line.includes("—") && !/split\(" — "\)/.test(line));
      assert.deepEqual(written, [], `${folder}/${name}`);
    }
});
