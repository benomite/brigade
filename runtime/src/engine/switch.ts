// Which engine the next agent starts on: the station's engine, or its fallback while the engine's quota is used up. A run whose
// stream says the quota ran out marks that engine used up until the quota's end (kept in a file: a restarted kitchen still knows);
// once that moment has passed the engine is the choice again, with nothing to do. With no fallback the kitchen waits.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Engine } from "./engine.ts";

export type Choice = { engine: Engine; fallback: boolean; until: number | null } | { waitUntil: number };
export type EngineState = { id: string; fallback: boolean; until: number | null };
export type EngineSwitch = {
  // The engine the next agent starts on, or when the kitchen may start one again.
  choose(): Choice;
  // A run that ended: its stream tells whether it ran out of the quota of the engine that cooked it.
  observe(engineId: string | undefined, stream: string): void;
  // What the station says of itself: the engine cooking now, whether it is the fallback, and until when.
  state(): EngineState;
};

// The station's engine and fallback, read from its settings file at each choice: absent, unreadable or naming no known engine, the first engine runs alone.
export function engineSettings(file: string | undefined): () => { engine?: string; fallbackEngine?: string } {
  return () => {
    try {
      if (file === undefined) return {};
      const read = JSON.parse(readFileSync(file, "utf8")) as { engine?: unknown; fallbackEngine?: unknown };
      return { ...(typeof read.engine === "string" ? { engine: read.engine } : {}), ...(typeof read.fallbackEngine === "string" ? { fallbackEngine: read.fallbackEngine } : {}) };
    } catch { return {}; }
  };
}

export function engineSwitch(options: { engines: readonly Engine[]; settings: () => { engine?: string; fallbackEngine?: string }; file: string; now?: () => number }): EngineSwitch {
  const now = options.now ?? Date.now;
  const exhausted = (): Record<string, number> => {
    try { return existsSync(options.file) ? (JSON.parse(readFileSync(options.file, "utf8")) as Record<string, number>) : {}; } catch { return {}; }
  };
  const pick = (id: string | undefined) => options.engines.find((one) => one.id === id);
  const first = (): Engine => options.engines[0] as Engine;
  const mainOf = (): Engine => pick(options.settings().engine) ?? first();
  const choose = (): Choice => {
    const settings = options.settings();
    const main = mainOf();
    const fallback = settings.fallbackEngine === main.id ? undefined : pick(settings.fallbackEngine);
    const ends = exhausted(), end = (one: Engine): number | null => { const at = ends[one.id]; return typeof at === "number" && at > now() ? at : null; };
    const mainEnd = end(main);
    if (mainEnd === null) return { engine: main, fallback: false, until: null };
    const fallbackEnd = fallback === undefined ? null : end(fallback);
    if (fallback !== undefined && fallbackEnd === null) return { engine: fallback, fallback: true, until: mainEnd };
    return { waitUntil: Math.min(mainEnd, fallbackEnd ?? mainEnd) };
  };
  return {
    choose,
    observe(engineId, stream) {
      const one = pick(engineId);
      const end = one?.readQuotaEnd(stream) ?? null;
      if (one === undefined || end === null || end <= now()) return;
      const ends = exhausted();
      if (ends[one.id] === end) return;
      mkdirSync(dirname(options.file), { recursive: true });
      writeFileSync(`${options.file}.tmp`, JSON.stringify({ ...ends, [one.id]: end }));
      renameSync(`${options.file}.tmp`, options.file);
    },
    state() {
      const chosen = choose();
      if ("waitUntil" in chosen) return { id: mainOf().id, fallback: false, until: chosen.waitUntil };
      return { id: chosen.engine.id, fallback: chosen.fallback, until: chosen.until };
    },
  };
}
