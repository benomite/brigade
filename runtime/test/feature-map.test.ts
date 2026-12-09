// The feature map (docs/feature-map.md) stays true: it names every gallery screen once, and only things that exist.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
// The folder is cited whole: a screen added there selects this test (tests-touches.mjs, #4921).
const ECRANS = join(ROOT, "scripts/capture-ecran/ecrans");

// The gallery's screens, as capture.ts lists them (each file of ecrans/ that exports `ecran`), without its browser.
async function gallery(): Promise<string[]> {
  const found: string[] = [];
  for (const file of readdirSync(ECRANS).filter((name) => name.endsWith(".ts")).sort()) {
    if (((await import(pathToFileURL(join(ECRANS, file)).href)) as { ecran?: unknown }).ecran !== undefined) found.push(file.slice(0, -3));
  }
  return found;
}
type Feature = { name: string; reach: string; screens: string[]; tests: string[]; diagram?: string };

const names = (line: string) => [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? "");

// A section is `## Name`, then bullets `- Reach: …`, `- Screens: `a`, `b``, `- Tests: `path``, and maybe `- Diagram: `path``.
function features(markdown: string): Feature[] {
  const found: Feature[] = [];
  for (const block of markdown.split(/^## /m).slice(1)) {
    const [name = "", ...lines] = block.split(/\r?\n/);
    const line = (key: string) => lines.find((candidate) => candidate.startsWith(`- ${key}: `))?.slice(key.length + 4) ?? "";
    found.push({ name: name.trim(), reach: line("Reach"), screens: names(line("Screens")), tests: names(line("Tests")), ...(line("Diagram") === "" ? {} : { diagram: names(line("Diagram"))[0] ?? "" }) });
  }
  return found;
}

describe("the feature map", () => {
  const all = features(readFileSync(join(ROOT, "docs", "feature-map.md"), "utf8"));

  test("every feature says how to reach it, and what proves it works", () => {
    assert.ok(all.length >= 10);
    assert.equal(new Set(all.map((feature) => feature.name)).size, all.length, "two features share a name");
    for (const feature of all) {
      assert.ok(feature.reach.length > 0, `${feature.name}: no Reach line`);
      assert.ok(feature.screens.length > 0 && feature.tests.length > 0, `${feature.name}: needs at least a screen and a test`);
    }
  });

  test("every gallery screen belongs to exactly one feature", async () => {
    const owners = new Map<string, string[]>();
    for (const feature of all) for (const screen of feature.screens) owners.set(screen, [...(owners.get(screen) ?? []), feature.name]);
    const known = await gallery();
    assert.deepEqual(known.filter((screen) => !owners.has(screen)), [], "screens with no feature: add each to a section of docs/feature-map.md");
    assert.deepEqual([...owners.keys()].filter((screen) => !known.includes(screen)), [], "the map names screens the gallery no longer has");
    assert.deepEqual([...owners].filter(([, by]) => by.length > 1), [], "a screen is in two features");
  });

  test("every test file and diagram it names exists", () => {
    const missing = all.flatMap((feature) => [...feature.tests, ...(feature.diagram === undefined ? [] : [feature.diagram])].filter((path) => !existsSync(join(ROOT, path))).map((path) => `${feature.name}: ${path}`));
    assert.deepEqual(missing, []);
  });
});
