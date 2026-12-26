import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { readJson, writeState } from "../shared/index.ts";
import type { Engine } from "./engine.ts";

export type Choice = { engine: Engine; fallback: boolean; until: number | null } | { waitUntil: number };
export type EngineState = { id: string; fallback: boolean; until: number | null };
export type EngineSwitch = {
  choose(): Choice;
  observe(engineId: string | undefined, stream: string): void;
  state(): EngineState;
};

export function engineSettings(file: string | undefined): () => { engine?: string; fallbackEngine?: string } {
  return () => {
    const read = (file === undefined ? null : readJson<{ engine?: unknown; fallbackEngine?: unknown } | null>(file, null)) ?? {};
    return { ...(typeof read.engine === "string" ? { engine: read.engine } : {}), ...(typeof read.fallbackEngine === "string" ? { fallbackEngine: read.fallbackEngine } : {}) };
  };
}

export function engineSwitch(options: { engines: readonly Engine[]; settings: () => { engine?: string; fallbackEngine?: string }; file: string; now?: () => number }): EngineSwitch {
  const now = options.now ?? Date.now;
  const exhausted = () => readJson<Record<string, number>>(options.file, {});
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
      writeState(options.file, { ...ends, [one.id]: end });
    },
    state() {
      const chosen = choose();
      if ("waitUntil" in chosen) return { id: mainOf().id, fallback: false, until: chosen.waitUntil };
      return { id: chosen.engine.id, fallback: chosen.fallback, until: chosen.until };
    },
  };
}
