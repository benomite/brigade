import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "..", "..");
const ECRANS = join(ROOT, "scripts/capture-ecran/ecrans");

const FRENCH = /[àâçéèêëîïôûùüÿœ«»]|\b(le|la|les|du|des|une|est|sur|pas|avec|dans|pour|qui|lu|depuis|chaque|fil|mais|aux|cette|sont|repris|tient)\b/i;

function sentencesOf(value: unknown, path: string): { path: string; text: string }[] {
  if (typeof value === "string") return /\s/.test(value.trim()) ? [{ path, text: value }] : [];
  if (Array.isArray(value)) return value.flatMap((one, rank) => sentencesOf(one, `${path}[${rank}]`));
  if (value !== null && typeof value === "object") return Object.entries(value).flatMap(([key, one]) => sentencesOf(one, `${path}.${key}`));
  return [];
}

test("no gallery screen shows a French sentence: write its data in English", async () => {
  const french: string[] = [];
  for (const file of readdirSync(ECRANS).filter((name) => name.endsWith(".ts")).sort()) {
    const { ecran } = (await import(pathToFileURL(join(ECRANS, file)).href)) as { ecran?: { donnees(): unknown } };
    if (ecran === undefined) continue;
    for (const { path, text } of sentencesOf(ecran.donnees(), file.slice(0, -3))) if (FRENCH.test(text)) french.push(`${path}: ${text.slice(0, 120)}`);
  }
  assert.deepEqual(french, []);
});
