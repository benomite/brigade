// What the station says of itself in its gist: `brigade-station.json`, with the engine in service (`moteur`: id, fallback,
// until) beside the fields the app reads (app/src/stations/document.ts). A station with no gist yet creates a secret one and shows
// a pairing code in its log (the app finds the gist by the code's fingerprint and pairs it); what it keeps is in
// `<BRIGADE_STATION_DIR>/appairage.json` (gist, code, pairing). A gist that is gone makes it start over. Fields the document
// already holds (its update and Max states) are kept as they are.
import { createHash, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { availableParallelism, hostname, release, type } from "node:os";
import { join } from "node:path";
import { writeSecret } from "../../shared/index.ts";
import type { Gh } from "../../code-host/index.ts";

export const STATION_FILE = "brigade-station.json";
const PAIRING_FILE = "brigade-appairage.json";
const LOCAL_FILE = "appairage.json";
// The app says a station offline after 2 × cadenceMs + 30 s: a sign of life every 5 minutes fits in 10.
export const BEAT_MS = 285_000;
const CODE_MS = 15 * 60_000;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export type EngineInService = { id: string; fallback: boolean; until: number | null };
export type Identity = { nom: string; machine: string; version: string; coeurs?: number };
type Local = { gist: string | null; appairee: boolean; code: string | null; expireLe: string | null; echus: string[] };

const fingerprint = (code: string) => createHash("sha256").update(code.replace("-", "")).digest("hex");
const drawCode = () => { const signs = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(""); return `${signs.slice(0, 4)}-${signs.slice(4)}`; };

function readLocal(root: string): Local {
  try {
    const read = JSON.parse(readFileSync(join(root, LOCAL_FILE), "utf8")) as Partial<Local>;
    return { gist: typeof read.gist === "string" && /^[0-9a-f]+$/i.test(read.gist) ? read.gist : null, appairee: read.appairee === true, code: typeof read.code === "string" ? read.code : null, expireLe: typeof read.expireLe === "string" ? read.expireLe : null, echus: Array.isArray(read.echus) ? read.echus.filter((one): one is string => typeof one === "string") : [] };
  } catch { return { gist: null, appairee: false, code: null, expireLe: null, echus: [] }; }
}

// The document to publish: what the gist holds (if anything), the station's identity, its projects, the engine in service and a new sign of life.
// What the station says it is: its name (`BRIGADE_STATION_NOM`, else its host's), its machine, its version and its cores.
export const identityOf = (env: Record<string, string | undefined>): Identity => ({ nom: env.BRIGADE_STATION_NOM || hostname().split(".")[0]!.toLowerCase().replace(/[^a-z0-9-]+/g, "-") || "station", machine: `${type()} ${release()}`, version: env.BRIGADE_STATION_VERSION || "dev", coeurs: availableParallelism() });

export function stationDocument(held: Record<string, unknown>, engine: EngineInService | undefined, now: number, extra: { identity?: Identity; projects?: string[]; local?: Local } = {}): Record<string, unknown> {
  const { moteur: _before, ...kept } = held;
  const local = extra.local;
  const pairing = local === undefined || local.appairee || local.code === null || local.expireLe === null ? null : { empreinte: fingerprint(local.code), expireLe: local.expireLe };
  return {
    brigade: "station", miseAJour: null, connexionMax: null, ...kept, ...extra.identity,
    ...(extra.projects === undefined ? {} : { projets: extra.projects }),
    ...(local === undefined ? {} : { appairage: pairing, echus: local.appairee ? [] : local.echus.map(fingerprint) }),
    signeDeVie: new Date(now).toISOString(), cadenceMs: BEAT_MS, arreteeLe: null,
    ...(engine === undefined ? {} : { moteur: { id: engine.id, fallback: engine.fallback, until: engine.until } }),
  };
}

// Publishes now. It writes when the engine or its projects changed since the last write or a beat has passed; false when it had nothing to write.
export function stationPublisher(options: { root: string; gh: Gh; engine: () => EngineInService | undefined; identity?: Identity; projects?: () => string[]; now?: () => number; say?: (line: string) => void }) {
  const now = options.now ?? Date.now;
  let written: string | null = null;
  let at = Number.NEGATIVE_INFINITY;
  let told: string | null = null;
  const file = join(options.root, LOCAL_FILE);
  return async (): Promise<boolean> => {
    let local = readLocal(options.root);
    const save = () => writeSecret(file, `${JSON.stringify(local, null, 2)}\n`);
    const projects = options.projects?.();
    const key = JSON.stringify([options.engine() ?? null, projects ?? null, local.gist]);
    if (key === written && now() - at < BEAT_MS) return false;
    try {
      let held: Record<string, unknown> = {};
      if (local.gist !== null) {
        let files: Record<string, { content?: unknown }> | null = null;
        try { files = (JSON.parse(await options.gh(["api", `/gists/${local.gist}`])) as { files?: Record<string, { content?: unknown }> }).files ?? {}; } catch (error) { if (!/404|Not Found/i.test((error as Error).message)) throw error; }
        if (files === null) { options.say?.("station: its gist is gone from GitHub — it creates another and is paired again"); local = { gist: null, appairee: false, code: null, expireLe: null, echus: [] }; save(); }
        else {
          const raw = files[STATION_FILE]?.content;
          if (typeof raw === "string") held = JSON.parse(raw) as Record<string, unknown>;
          if (held === null || typeof held !== "object" || (options.identity === undefined && held.brigade !== "station")) return false;
          const paired = files[PAIRING_FILE]?.content;
          if (!local.appairee && typeof paired === "string") {
            const printed = (JSON.parse(paired) as { empreinte?: unknown }).empreinte;
            if ([...(local.code === null ? [] : [local.code]), ...local.echus].some((code) => fingerprint(code) === printed)) { local = { ...local, appairee: true, code: null, expireLe: null, echus: [] }; save(); options.say?.("station: paired to the app — it shows no code any more"); }
          }
        }
      }
      const instant = now();
      if (options.identity !== undefined && !local.appairee && (local.code === null || local.expireLe === null || Date.parse(local.expireLe) <= instant)) {
        local = { ...local, code: drawCode(), expireLe: new Date(instant + CODE_MS).toISOString(), echus: (local.code === null ? local.echus : [local.code, ...local.echus]).slice(0, 5) };
        save();
      }
      const content = `${JSON.stringify(stationDocument(held, options.engine(), instant, { identity: options.identity, projects, local: options.identity === undefined ? undefined : local }), null, 2)}\n`;
      if (local.gist === null) {
        const made = JSON.parse(await options.gh(["api", "-X", "POST", "/gists", "--input", "-"], JSON.stringify({ description: `brigade — station ${options.identity?.nom ?? ""}`, public: false, files: { [STATION_FILE]: { content } } }))) as { id?: unknown };
        if (typeof made.id !== "string") throw new Error("GitHub gave no gist id");
        local = { ...local, gist: made.id };
        save();
      } else await options.gh(["api", "-X", "PATCH", `/gists/${local.gist}`, "--input", "-"], JSON.stringify({ files: { [STATION_FILE]: { content } } }));
      written = JSON.stringify([options.engine() ?? null, projects ?? null, local.gist]);
      at = now();
      if (!local.appairee && local.code !== null && local.code !== told) { told = local.code; options.say?.(`brigade : station à appairer — tape ce code dans l'app : ${local.code} (valable jusqu'à ${new Date(Date.parse(local.expireLe ?? "")).toISOString().slice(11, 16)})`); }
      return true;
    } catch (error) {
      options.say?.(`station: its engine is not published in its gist — ${(error as Error).message}`);
      return false;
    }
  };
}
