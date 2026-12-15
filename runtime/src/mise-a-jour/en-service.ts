// Ce que la station dit d'elle-même quand elle a démarré : sa version, son pid, depuis quand, et les projets qu'elle
// sert. Un fichier sous son répertoire (`<BRIGADE_STATION_DIR>/en-service`), réécrit à chaque changement.
//
// C'est ce que la mise à jour attend pour garder une version : la station relancée sur elle a démarré, sous le pid que
// systemd lui donne, et sert au moins les projets que la version d'avant servait. Un process qui tourne ne suffit pas.
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REFUSAL_CODES, type RefusalCode } from "../projets/refusal-codes.ts";
import type { LockState } from "../lock/project-lock.ts";

export const EN_SERVICE = "en-service";

// `refuses` : les projets de la configuration que la station n'a pas pu ouvrir, et pourquoi. `causes` : la cause de
// chacun pour le chef (`projets/refusal-codes.ts`) — absent quand aucun n'est refusé, et d'une station d'avant ce champ.
// `locks` : le verrou de chaque projet servi, sans son motif (qui ne va qu'au journal) — absent d'une station d'avant ; un
// lecteur plus ancien l'ignore. `closers` : pourquoi le closer d'un projet n'ouvre pas d'issue de fermeture (une ligne,
// `closer.ts`) — absent quand il n'a rien à dire.
export type Locks = Record<string, LockState["state"]>;
export type EnService = { version: string; pid: number; depuis: string; servis: string[]; refuses: Record<string, string>; causes?: Record<string, RefusalCode>; locks?: Locks; closers?: Record<string, string>; engine?: { id: string; fallback: boolean; until: number | null } };
const LOCK_STATES: readonly string[] = ["held", "elsewhere", "stopped", "unknown"];

// La version du runtime qui tourne : celle que la construction du paquet écrit dans son package.json (hors du paquet, celle du dépôt).
export function versionDuRuntime(): string {
  try {
    const lu = JSON.parse(readFileSync(join(import.meta.dirname, "../../package.json"), "utf8")) as { version?: unknown };
    return typeof lu.version === "string" && lu.version !== "" ? lu.version : "inconnue";
  } catch { return "inconnue"; }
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

// La station annonce qu'elle est en service, puis réannonce dès que ce qu'elle sert change. Rend de quoi arrêter ; n'empêche jamais le process de sortir.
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
      writeFileSync(`${fichier}.${pid}`, texte);
      renameSync(`${fichier}.${pid}`, fichier);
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
