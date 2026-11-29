// The kitchen's own footing (#4882): its working directory and its binary must exist while it runs. A copy of the app that an
// update removed takes both with it, and every `gh` or `git` the kitchen starts then fails with "Unable to read current working
// directory". Checked before any git, gh or agent launch: when one is gone the kitchen says why once and exits with `RESTART_CODE`,
// and what holds it (the app, the background host, launchd, systemd) starts it again from the installed app. A kitchen a person
// stopped (SIGTERM, SIGINT) is dead before any check: nothing starts it again.
import { statSync } from "node:fs";

// Not 0 (a clean stop), not 2 (the station's "refused to start").
export const RESTART_CODE = 75;

// Who a path is, not where it is: an update renames the app away and puts a new one at the same path, so `existsSync` on the
// path the process started with is true again while the process still runs from the removed or renamed copy.
// Throws when nothing is there, or when what is there was unlinked (a directory or a binary a process still holds).
export function identityOf(path: string): string {
  const stat = statSync(path);
  if (stat.nlink === 0) throw new Error(`${path} was removed`);
  return `${stat.dev}:${stat.ino}`;
}

// What the process really runs from: "." is the kernel's working directory (it follows a rename, and a replacement at the old
// path is another directory), /proc/self/exe the running binary; elsewhere the binary read when the process started.
export function runningBinary(binary: string = process.execPath): () => string {
  if (process.platform === "linux") return () => identityOf("/proc/self/exe");
  const started = (() => { try { return identityOf(binary); } catch { return null; } })();
  return () => started ?? identityOf(binary);
}

export type Footing = { cwd: () => string; binary: string; identity: (path: string) => string; cwdNow: () => string; binaryNow: () => string };

const here: Footing = { cwd: () => process.cwd(), binary: process.execPath, identity: identityOf, cwdNow: () => identityOf("."), binaryNow: runningBinary() };

const isThere = (footing: Footing, path: string, now: () => string) => {
  try {
    return footing.identity(path) === now();
  } catch {
    return false;
  }
};

// Why the kitchen cannot go on, or null.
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

// `check()` exits when the footing is gone; it says why on its first (and only) call that finds it so.
export function footingGuard(log: (line: string) => void, exit: (code: number) => void = process.exit, footing: Footing = here) {
  let said = false;
  const check = () => {
    const why = whyRestart(footing);
    if (why === null || said) return;
    said = true;
    log(`restarting from the installed app: ${why}`);
    exit(RESTART_CODE);
  };
  // A function that checks first, then runs.
  const guarded = <A extends unknown[], R>(run: (...args: A) => R) => (...args: A): R => {
    check();
    return run(...args);
  };
  return { check, guarded };
}
