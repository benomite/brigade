import { statSync } from "node:fs";

export const RESTART_CODE = 75;

export function identityOf(path: string): string {
  const stat = statSync(path);
  if (stat.nlink === 0) throw new Error(`${path} was removed`);
  return `${stat.dev}:${stat.ino}`;
}

export function runningBinary(binary: string = process.execPath): () => string {
  if (process.platform === "linux") return () => identityOf("/proc/self/exe");
  const started = (() => { try { return identityOf(binary); } catch { return null; } })();
  return () => started ?? identityOf(binary);
}

export type Footing = { cwd: () => string; binary: string; identity: (path: string) => string; cwdNow: () => string; binaryNow: () => string };

const here: Footing = { cwd: () => process.cwd(), binary: process.execPath, identity: identityOf, cwdNow: () => identityOf("."), binaryNow: runningBinary() };

const isThere = (footing: Footing, path: string, now: () => string) => {
  try { return footing.identity(path) === now(); } catch { return false; }
};

export function whyRestart(footing: Footing = here): string | null {
  let cwd: string;
  try {
    cwd = footing.cwd();
  } catch {
    return "its working directory no longer exists";
  }
  if (!isThere(footing, cwd, footing.cwdNow)) return `its working directory ${cwd} no longer exists`;
  return isThere(footing, footing.binary, footing.binaryNow) ? null : `its binary ${footing.binary} no longer exists`;
}

export function footingGuard(log: (line: string) => void, exit: (code: number) => void = process.exit, footing: Footing = here) {
  let said = false;
  const check = () => {
    const why = whyRestart(footing);
    if (why === null || said) return;
    said = true;
    log(`restarting from the installed app: ${why}`);
    exit(RESTART_CODE);
  };
  const guarded = <A extends unknown[], R>(run: (...args: A) => R) => (...args: A): R => (check(), run(...args));
  return { check, guarded };
}
