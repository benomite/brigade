// What a screen needs of the engines: those that run, and the one the kitchen says is cooking (`en-service`).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ENGINES } from "./index.ts";

export type Cooking = { id: string; fallback: boolean; until: number | null };
export const ENGINES_SHOWN = ENGINES.map((one) => ({ id: one.id, name: one.name }));

export function readCooking(root: string): Cooking | undefined {
  try {
    const said = (JSON.parse(readFileSync(join(root, "en-service"), "utf8")) as { engine?: { id?: unknown; fallback?: unknown; until?: unknown } }).engine;
    return typeof said?.id === "string" && typeof said.fallback === "boolean" && (said.until === null || typeof said.until === "number") ? { id: said.id, fallback: said.fallback, until: said.until } : undefined;
  } catch { return undefined; }
}

export function shownSettings<T extends object>(settings: T, root: string): T | (T & { engines: typeof ENGINES_SHOWN; cooking?: Cooking }) {
  const cooking = readCooking(root);
  return "refus" in settings ? settings : { ...settings, engines: ENGINES_SHOWN, ...(cooking === undefined ? {} : { cooking }) };
}
