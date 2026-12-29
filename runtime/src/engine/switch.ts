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
  const first = (): Engine => options.engines[0] as Engine;
  const mainOf = (): Engine => pick(options.settings().engine) ?? first();
  const choose = (allowed?: AllowedEngines): Choice => {
    if (allowed !== undefined && "problem" in allowed) return { blocked: allowed.problem };
    const settings = options.settings();
    const main = mainOf();
    const fallback = settings.fallbackEngine === main.id ? undefined : pick(settings.fallbackEngine);
    const ends = exhausted(), end = (one: Engine): number | null => { const at = ends[one.id]; return typeof at === "number" && at > now() ? at : null; };
    const permitted = (one: Engine) => allowed === undefined || allowed.includes(one.id);
    const candidates = [main, ...(fallback === undefined ? [] : [fallback])].filter(permitted);
    if (candidates.length === 0) return { blocked: `none of the station's engines (${[main, ...(fallback === undefined ? [] : [fallback])].map((one) => one.id).join(", ")}) is allowed` };
    const free = candidates.find((one) => end(one) === null);
    if (free === undefined) return { waitUntil: Math.min(...candidates.map((one) => end(one) as number)) };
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
      if ("blocked" in chosen) return { id: mainOf().id, fallback: false, until: null };
      if ("waitUntil" in chosen) return { id: mainOf().id, fallback: false, until: chosen.waitUntil };
      return { id: chosen.engine.id, fallback: chosen.fallback, until: chosen.until };
    },
  };
}

export function allowedEngines(declared: AllowedEngines, known: readonly Engine[]): AllowedEngines {
  if (declared === undefined || "problem" in declared) return declared;
  const unknown = declared.filter((id) => !known.some((one) => one.id === id)) ?? [];
  if (unknown.length === 0) return declared;
  return { problem: `.brigade/kitchen.json: "engines" names ${unknown.map((id) => JSON.stringify(id)).join(", ")}, which ${unknown.length === 1 ? "is" : "are"} not an engine of Brigade (${known.map((one) => one.id).join(", ")})` };
}

export function engineWait(sw: Pick<EngineSwitch, "choose">, allowed: AllowedEngines): string | null {
  if (allowed === undefined) return null;
  const chosen = sw.choose(allowed);
  if ("blocked" in chosen) return `no agent of the project starts: ${chosen.blocked}${Array.isArray(allowed) ? `; the project allows ${allowed.join(", ")}` : ""}`;
  if ("waitUntil" in chosen) return `no agent of the project starts until ${new Date(chosen.waitUntil).toISOString()}: every engine it allows (${(allowed as readonly string[]).join(", ")}) is out of quota`;
  return null;
}
