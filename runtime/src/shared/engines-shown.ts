// What a screen needs of the engines: those that run, and the one the kitchen says is cooking (`en-service`).
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type Cooking = { id: string; fallback: boolean; until: number | null };
// The one place an engine is named: the adapters take their id and name from here, the settings offer these and no other
// (runtime/test/engines-shown.test.ts keeps them equal to the runtime's `ENGINES`).
export const CLAUDE_SHOWN = { id: "claude-subscription", name: "Claude (subscription)" };
export const CLAUDE_API_SHOWN = { id: "claude-api-key", name: "Claude (API key)" };
export const CODEX_SHOWN = { id: "codex", name: "Codex" };
export const ENGINES_SHOWN = [CLAUDE_SHOWN, CLAUDE_API_SHOWN, CODEX_SHOWN];

export function readCooking(root: string): Cooking | undefined {
  try {
    const said = (JSON.parse(readFileSync(join(root, "en-service"), "utf8")) as { engine?: { id?: unknown; fallback?: unknown; until?: unknown } }).engine;
    return typeof said?.id === "string" && typeof said.fallback === "boolean" && (said.until === null || typeof said.until === "number") ? { id: said.id, fallback: said.fallback, until: said.until } : undefined;
  } catch { return undefined; }
}

// An engine as the settings offer it: `lacks` says why this computer cannot cook on it (the safeguard it cannot supply), when it cannot.
export type EngineOffered = { id: string; name: string; lacks?: string };

// `lacks(id)`: the words of the safeguard this computer cannot supply for that engine, or null.
export function shownSettings<T extends object>(settings: T, root: string, lacks: (id: string) => string | null = () => null): T | (T & { engines: EngineOffered[]; cooking?: Cooking }) {
  const cooking = readCooking(root);
  const engines = ENGINES_SHOWN.map((one) => ({ ...one, ...(lacks(one.id) === null ? {} : { lacks: lacks(one.id) as string }) }));
  return "refus" in settings ? settings : { ...settings, engines, ...(cooking === undefined ? {} : { cooking }) };
}
