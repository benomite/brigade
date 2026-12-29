import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { readJson, writeState } from "../shared/index.ts";
import type { Engine } from "./engine.ts";

export type Choice = { engine: Engine; fallback: boolean; until: number | null } | { waitUntil: number } | { blocked: string };
export type AllowedEngines = readonly string[] | undefined | { problem: string };
export type EngineState = { id: string; fallback: boolean; until: number | null };
export type EngineSwitch = {
  choose(allowed?: AllowedEngines): Choice;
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
  const mainOf = (): Engine => pick(options.settings().engine) ?? (options.engines[0] as Engine);
  const choose = (allowed?: AllowedEngines): Choice => {
    if (allowed !== undefined && "problem" in allowed) return { blocked: allowed.problem };
    const settings = options.settings();
    const main = mainOf();
    const fallback = settings.fallbackEngine === main.id ? undefined : pick(settings.fallbackEngine);
    const ends = exhausted();
    const end = (one: Engine): number => ((ends[one.id] ?? 0) > now() ? (ends[one.id] as number) : 0);
    const station = fallback === undefined ? [main] : [main, fallback];
    const candidates = station.filter((one) => allowed === undefined || allowed.includes(one.id));
    if (candidates.length === 0) return { blocked: "none of the station's engines is allowed" };
    const free = candidates.find((one) => end(one) === 0);
    if (free === undefined) return { waitUntil: Math.min(...candidates.map(end)) };
    return { engine: free, fallback: free !== main, until: free === main ? null : end(main) };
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
      if ("blocked" in chosen || "waitUntil" in chosen) return { id: mainOf().id, fallback: false, until: "waitUntil" in chosen ? chosen.waitUntil : null };
      return { id: chosen.engine.id, fallback: chosen.fallback, until: chosen.until };
    },
  };
}
