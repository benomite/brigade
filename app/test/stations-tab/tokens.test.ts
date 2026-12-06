// The Stations tab and what it opens speak only the tokens of docs/design.md (#5326): no old surface, line, text,
// `--attend*`, `--bouton` or `--rayon-carte`, and no em dash in what they say.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const VUE = join(import.meta.dirname, "../../src/vue");
const FOLDERS = ["stations-tab", "choice-station", "stations-quota", "projects-served", "project/stations", "engine", "station/page"];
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
      // A refusal read from the station is split on its own " — "; only what the app writes counts.
      const written = text.split("\n").filter((line) => line.includes("—") && !/split\(" — "\)/.test(line));
      assert.deepEqual(written, [], `${folder}/${name}`);
    }
});
