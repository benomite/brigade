import { readFileSync } from "node:fs";
import { readJson, writeWhole, REFUSAL_CODES, type RefusalCode } from "../shared/index.ts";
import { join } from "node:path";
import type { LockState } from "../lock/index.ts";

export const IN_SERVICE = "en-service";

export type Locks = Record<string, LockState["state"]>;
export type InService = { version: string; pid: number; depuis: string; servis: string[]; refuses: Record<string, string>; causes?: Record<string, RefusalCode>; locks?: Locks; closers?: Record<string, string>; enginesWait?: Record<string, string>; engine?: { id: string; fallback: boolean; until: number | null } };
const LOCK_STATES: readonly string[] = ["held", "elsewhere", "stopped", "unknown"];

export function runtimeVersion(): string {
  const { version } = readJson<{ version?: unknown }>(join(import.meta.dirname, "../../package.json"), {});
  return typeof version === "string" && version !== "" ? version : "inconnue";
}

const MAX_REASON = 200;

export function readInService(root: string): InService | null {
  try {
    const readOne = JSON.parse(readFileSync(join(root, IN_SERVICE), "utf8")) as Partial<InService>;
    if (typeof readOne.version !== "string" || typeof readOne.pid !== "number" || typeof readOne.depuis !== "string" || !Array.isArray(readOne.servis)) return null;
    const causes = typeof readOne.causes === "object" && readOne.causes !== null ? Object.entries(readOne.causes).filter(([, code]) => (REFUSAL_CODES as readonly unknown[]).includes(code)) : [];
    const locks = typeof readOne.locks === "object" && readOne.locks !== null && !Array.isArray(readOne.locks) ? Object.entries(readOne.locks).filter(([, state]) => LOCK_STATES.includes(state as string)) : [];
    const closers = typeof readOne.closers === "object" && readOne.closers !== null && !Array.isArray(readOne.closers) ? Object.entries(readOne.closers).flatMap(([name, reason]) => (typeof reason === "string" ? [[name, reason.slice(0, MAX_REASON)]] : [])) : [];
    const enginesWait = typeof readOne.enginesWait === "object" && readOne.enginesWait !== null && !Array.isArray(readOne.enginesWait) ? Object.entries(readOne.enginesWait).flatMap(([name, reason]) => (typeof reason === "string" ? [[name, reason.slice(0, MAX_REASON)]] : [])) : [];
    const e = readOne.engine as Partial<NonNullable<InService["engine"]>> | undefined;
    const engine = typeof e === "object" && e !== null && typeof e.id === "string" && typeof e.fallback === "boolean" && (e.until === null || typeof e.until === "number") ? { id: e.id.slice(0, 100), fallback: e.fallback, until: e.until } : null;
    return {
      version: readOne.version.slice(0, 100),
      pid: readOne.pid,
      depuis: readOne.depuis,
      servis: readOne.servis.filter((name): name is string => typeof name === "string"),
      refuses: Object.fromEntries(Object.entries(typeof readOne.refuses === "object" && readOne.refuses !== null ? readOne.refuses : {}).flatMap(([name, reason]) => (typeof reason === "string" ? [[name, reason.slice(0, MAX_REASON)]] : []))),
      ...(causes.length === 0 ? {} : { causes: Object.fromEntries(causes) }),
      ...(locks.length === 0 ? {} : { locks: Object.fromEntries(locks) }),
      ...(closers.length === 0 ? {} : { closers: Object.fromEntries(closers) }),
      ...(enginesWait.length === 0 ? {} : { enginesWait: Object.fromEntries(enginesWait) }),
      ...(engine === null ? {} : { engine }),
    };
  } catch { return null; }
}

export function announceInService(
  root: string,
  read: () => { servis: string[]; refuses: Record<string, string>; causes?: Record<string, RefusalCode>; locks?: Locks; closers?: Record<string, string>; enginesWait?: Record<string, string>; engine?: InService["engine"] },
  options: { version?: string; pid?: number; maintenant?: () => Date; intervalleMs?: number; dire?: (line: string) => void } = {},
): () => void {
  const version = options.version ?? runtimeVersion();
  const since = (options.maintenant ?? (() => new Date()))().toISOString();
  const pid = options.pid ?? process.pid;
  const file = join(root, IN_SERVICE);
  let written = "";
  let saysFailure = false;
  const announce = () => {
    const { servis: served, refuses: refused, causes = {}, locks = {}, closers = {}, enginesWait = {}, engine } = read();
    const text = `${JSON.stringify({ version, pid, depuis: since, servis: [...served].sort(), refuses: refused, ...(Object.keys(causes).length === 0 ? {} : { causes }), ...(Object.keys(locks).length === 0 ? {} : { locks }), ...(Object.keys(closers).length === 0 ? {} : { closers }), ...(Object.keys(enginesWait).length === 0 ? {} : { enginesWait }), ...(engine === undefined ? {} : { engine }) } satisfies InService)}\n`;
    if (text === written) return;
    try {
      writeWhole(file, text);
      written = text;
      saysFailure = false;
    } catch (error) {
      if (!saysFailure) options.dire?.(`brigade : station — son démarrage ne s'écrit pas (${file}) : ${(error as Error).message} ; une mise à jour ne pourra pas le constater`);
      saysFailure = true;
    }
  };
  announce();
  const standby = setInterval(announce, options.intervalleMs ?? 2000);
  standby.unref();
  return () => clearInterval(standby);
}
