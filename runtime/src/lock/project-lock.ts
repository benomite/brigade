// What a station knows of one project's lock (#5149, plan 2026-12-01-one-station-lock.md, task 3): read before each of
// the project's turns, taken when it has never existed, and logged when it changes. In this first release it blocks
// nothing: the kitchen runs every turn, whatever it says.
import { markOf, moveLock, readLock, STOPPED } from "./lock.ts";
import type { Git } from "../worktree-git.ts";

// `unknown`'s reason is private: it goes to the log only, never to `en-service`.
export type LockState = { state: "held" | "elsewhere" | "stopped" } | { state: "unknown"; reason: string };

const NOT_ENFORCED = "this station still cooks (not enforced yet)";
const lineOf = (lock: LockState): string => {
  if (lock.state === "unknown") return `the lock is unknown: ${lock.reason}; ${NOT_ENFORCED}`;
  if (lock.state === "held") return "the lock is held by this station";
  return lock.state === "elsewhere" ? `the lock is held by another station; ${NOT_ENFORCED}` : `the lock says the project is stopped; ${NOT_ENFORCED}`;
};
const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split("\n").map((line) => line.trim()).filter(Boolean).join(" ").slice(0, 300) || "no reason given";

export function projectLock(options: { git: Git; clone: string; id: () => string; log: (line: string) => void }): { check(): Promise<LockState>; last(): LockState | null } {
  let last: LockState | null = null;
  const read = async (): Promise<LockState> => {
    let id: string;
    try { id = options.id(); } catch (error) { return { state: "unknown", reason: `the station's ID is unusable — ${reasonOf(error)}` }; }
    try {
      let mark = await readLock(options.git, options.clone);
      // Taken only if it has never existed; after that, only its holder or the user moves it.
      if (mark === null) mark = (await moveLock(options.git, options.clone, null, id)) === "moved" ? markOf(id) : await readLock(options.git, options.clone);
      if (mark === markOf(id)) return { state: "held" };
      return { state: mark === markOf(STOPPED) ? "stopped" : "elsewhere" };
    } catch (error) {
      return { state: "unknown", reason: reasonOf(error) };
    }
  };
  return {
    // Never throws: what cannot be told is `unknown`.
    async check() {
      const now = await read().catch((error: unknown): LockState => ({ state: "unknown", reason: reasonOf(error) }));
      if (last === null || lineOf(last) !== lineOf(now)) options.log(lineOf(now));
      return (last = now);
    },
    last: () => last,
  };
}
