import { readFileSync } from "node:fs";
import { readJson, writeWhole, REFUSAL_CODES, type RefusalCode } from "../shared/index.ts";
import { join } from "node:path";
import type { LockState } from "../lock/index.ts";

export const EN_SERVICE = "en-service";

export type Locks = Record<string, LockState["state"]>;
export type EnService = { version: string; pid: number; depuis: string; servis: string[]; refuses: Record<string, string>; causes?: Record<string, RefusalCode>; locks?: Locks; closers?: Record<string, string>; engine?: { id: string; fallback: boolean; until: number | null } };
const LOCK_STATES: readonly string[] = ["held", "elsewhere", "stopped", "unknown"];

export function versionDuRuntime(): string {
  const { version } = readJson<{ version?: unknown }>(join(import.meta.dirname, "../../package.json"), {});
  return typeof version === "string" && version !== "" ? version : "inconnue";
}

const MOTIF_MAX = 200;

export function lireEnService(racine: string): EnService | null {
  try {
    const lu = JSON.parse(readFileSync(join(racine, EN_SERVICE), "utf8")) as Partial<EnService>;
    if (typeof lu.version !== "string" || typeof lu.pid !== "number" || typeof lu.depuis !== "string" || !Array.isArray(lu.servis)) return null;
    const causes = typeof lu.causes === "object" && lu.causes !== null ? Object.entries(lu.causes).filter(([, code]) => (REFUSAL_CODES as readonly unknown[]).includes(code)) : [];
    const locks = typeof lu.locks === "object" && lu.locks !== null && !Array.isArray(lu.locks) ? Object.entries(lu.locks).filter(([, state]) => LOCK_STATES.includes(state as string)) : [];
    const closers = typeof lu.closers === "object" && lu.closers !== null && !Array.isArray(lu.closers) ? Object.entries(lu.closers).flatMap(([nom, motif]) => (typeof motif === "string" ? [[nom, motif.slice(0, MOTIF_MAX)]] : [])) : [];
    const e = lu.engine as Partial<NonNullable<EnService["engine"]>> | undefined;
    const engine = typeof e === "object" && e !== null && typeof e.id === "string" && typeof e.fallback === "boolean" && (e.until === null || typeof e.until === "number") ? { id: e.id.slice(0, 100), fallback: e.fallback, until: e.until } : null;
    return {
      version: lu.version.slice(0, 100),
      pid: lu.pid,
      depuis: lu.depuis,
      servis: lu.servis.filter((nom): nom is string => typeof nom === "string"),
      refuses: Object.fromEntries(Object.entries(typeof lu.refuses === "object" && lu.refuses !== null ? lu.refuses : {}).flatMap(([nom, motif]) => (typeof motif === "string" ? [[nom, motif.slice(0, MOTIF_MAX)]] : []))),
      ...(causes.length === 0 ? {} : { causes: Object.fromEntries(causes) }),
      ...(locks.length === 0 ? {} : { locks: Object.fromEntries(locks) }),
      ...(closers.length === 0 ? {} : { closers: Object.fromEntries(closers) }),
      ...(engine === null ? {} : { engine }),
    };
  } catch { return null; }
}

export function annoncerEnService(
  racine: string,
  lire: () => { servis: string[]; refuses: Record<string, string>; causes?: Record<string, RefusalCode>; locks?: Locks; closers?: Record<string, string>; engine?: EnService["engine"] },
  options: { version?: string; pid?: number; maintenant?: () => Date; intervalleMs?: number; dire?: (ligne: string) => void } = {},
): () => void {
  const version = options.version ?? versionDuRuntime();
  const depuis = (options.maintenant ?? (() => new Date()))().toISOString();
  const pid = options.pid ?? process.pid;
  const fichier = join(racine, EN_SERVICE);
  let ecrit = "";
  let ditEchec = false;
  const annoncer = () => {
    const { servis, refuses, causes = {}, locks = {}, closers = {}, engine } = lire();
    const texte = `${JSON.stringify({ version, pid, depuis, servis: [...servis].sort(), refuses, ...(Object.keys(causes).length === 0 ? {} : { causes }), ...(Object.keys(locks).length === 0 ? {} : { locks }), ...(Object.keys(closers).length === 0 ? {} : { closers }), ...(engine === undefined ? {} : { engine }) } satisfies EnService)}\n`;
    if (texte === ecrit) return;
    try {
      writeWhole(fichier, texte);
      ecrit = texte;
      ditEchec = false;
    } catch (erreur) {
      if (!ditEchec) options.dire?.(`brigade : station — son démarrage ne s'écrit pas (${fichier}) : ${(erreur as Error).message} ; une mise à jour ne pourra pas le constater`);
      ditEchec = true;
    }
  };
  annoncer();
  const veille = setInterval(annoncer, options.intervalleMs ?? 2000);
  veille.unref();
  return () => clearInterval(veille);
}
