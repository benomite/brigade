// What the station says of itself in its gist: `brigade-station.json`, with the engine in service (`moteur`: id, fallback,
// until) beside the fields the app reads (app/src/stations/document.ts). The gist is the one the station was paired through
// (`<BRIGADE_STATION_DIR>/appairage.json`, its `gist`): with none, or one that is gone, nothing is written. Fields the document
// already holds (its pairing, its update and Max states) are kept as they are; only `moteur` and the sign of life change.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Gh } from "../kitchen/github.ts";

export const STATION_FILE = "brigade-station.json";
const LOCAL_FILE = "appairage.json";
// The app says a station offline after 2 × cadenceMs + 30 s: a sign of life every 5 minutes fits in 10.
export const BEAT_MS = 285_000;
export type EngineInService = { id: string; fallback: boolean; until: number | null };

const gistOf = (root: string): string | null => {
  try {
    const { gist } = JSON.parse(readFileSync(join(root, LOCAL_FILE), "utf8")) as { gist?: unknown };
    return typeof gist === "string" && /^[0-9a-f]+$/i.test(gist) ? gist : null;
  } catch { return null; }
};

// The document to publish: the one the gist holds, with the engine in service and a new sign of life.
export function stationDocument(held: Record<string, unknown>, engine: EngineInService | undefined, now: number): Record<string, unknown> {
  const { moteur: _before, ...kept } = held;
  return { ...kept, signeDeVie: new Date(now).toISOString(), cadenceMs: BEAT_MS, ...(engine === undefined ? {} : { moteur: { id: engine.id, fallback: engine.fallback, until: engine.until } }) };
}

// Publishes now. It writes when the engine changed since the last write or a beat has passed; false when it had nothing to write or no gist to write to.
export function stationPublisher(options: { root: string; gh: Gh; engine: () => EngineInService | undefined; now?: () => number; say?: (line: string) => void }) {
  const now = options.now ?? Date.now;
  let written: string | null = null;
  let at = Number.NEGATIVE_INFINITY;
  return async (): Promise<boolean> => {
    const gist = gistOf(options.root);
    if (gist === null) return false;
    const key = JSON.stringify(options.engine() ?? null);
    if (key === written && now() - at < BEAT_MS) return false;
    try {
      const files = (JSON.parse(await options.gh(["api", `/gists/${gist}`])) as { files?: Record<string, { content?: unknown }> }).files ?? {};
      const raw = files[STATION_FILE]?.content;
      if (typeof raw !== "string") return false;
      const held = JSON.parse(raw) as Record<string, unknown>;
      if (held === null || typeof held !== "object" || held.brigade !== "station") return false;
      const content = `${JSON.stringify(stationDocument(held, options.engine(), now()), null, 2)}\n`;
      await options.gh(["api", "-X", "PATCH", `/gists/${gist}`, "--input", "-"], JSON.stringify({ files: { [STATION_FILE]: { content } } }));
      written = key;
      at = now();
      return true;
    } catch (error) {
      options.say?.(`station: its engine is not published in its gist — ${(error as Error).message}`);
      return false;
    }
  };
}

// Looks every minute; never keeps the process alive.
export function keepPublishing(publish: () => Promise<boolean>, everyMs = 60_000): void {
  void publish();
  setInterval(() => void publish(), everyMs).unref();
}
