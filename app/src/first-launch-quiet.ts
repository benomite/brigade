// The first minutes of a fresh install stay quiet: no update banner, no "not up to date" mark. The moment of the first
// launch on this computer is recorded once; an install that already has a record, or a projects file, is not fresh.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const QUIET_MS = 15 * 60_000;

// The end of the quiet period (epoch ms), or null when this install is not a fresh one (or its quiet period was not recorded).
export function quietUntil(settings: { record: string; projectsFile: string; now: number }): number | null {
  try {
    const saved = JSON.parse(readFileSync(settings.record, "utf8")) as { firstLaunch?: unknown; fresh?: unknown };
    return typeof saved.firstLaunch === "number" && saved.fresh !== false ? saved.firstLaunch + QUIET_MS : null;
  } catch {
    // No record yet: the first launch if there is no projects file either.
  }
  const fresh = !existsSync(settings.projectsFile);
  try {
    mkdirSync(dirname(settings.record), { recursive: true });
    writeFileSync(settings.record, JSON.stringify({ firstLaunch: settings.now, fresh }));
  } catch {
    return null;
  }
  return fresh ? settings.now + QUIET_MS : null;
}

// What the bar follows of the shared list, without its "not up to date" mark while the install is quiet.
export function withoutLateWhenQuiet<F extends { listePasAJour?: unknown }>(followed: F, until: number | null, now: number): F {
  if (until === null || now >= until) return followed;
  const { listePasAJour: _late, ...rest } = followed;
  return rest as F;
}
