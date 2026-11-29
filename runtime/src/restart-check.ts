// The kitchen's own footing (#4882): its working directory and its binary must exist while it runs. A copy of the app that an
// update removed takes both with it, and every `gh` or `git` the kitchen starts then fails with "Unable to read current working
// directory". Checked before any git, gh or agent launch: when one is gone the kitchen says why once and exits with `RESTART_CODE`,
// and what holds it (the app, the background host, launchd, systemd) starts it again from the installed app. A kitchen a person
// stopped (SIGTERM, SIGINT) is dead before any check: nothing starts it again.
import { existsSync } from "node:fs";

// Not 0 (a clean stop), not 2 (the station's "refused to start").
export const RESTART_CODE = 75;

export type Footing = { cwd: () => string; binary: string; exists: (path: string) => boolean };

const here: Footing = { cwd: () => process.cwd(), binary: process.execPath, exists: existsSync };

// Why the kitchen cannot go on, or null.
export function whyRestart(footing: Footing = here): string | null {
  try {
    const cwd = footing.cwd();
    if (!footing.exists(cwd)) return `its working directory ${cwd} no longer exists`;
  } catch {
    return "its working directory no longer exists";
  }
  return footing.exists(footing.binary) ? null : `its binary ${footing.binary} no longer exists`;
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
