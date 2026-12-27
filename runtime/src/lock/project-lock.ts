import { markOf, moveLock, readLock, STOPPED } from "./lock.ts";
import type { Git } from "../shared/index.ts";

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
      if (mark === null) mark = (await moveLock(options.git, options.clone, null, id)) === "moved" ? markOf(id) : await readLock(options.git, options.clone);
      return mark === markOf(id) ? { state: "held" } : { state: mark === markOf(STOPPED) ? "stopped" : "elsewhere" };
    } catch (error) {
      return { state: "unknown", reason: reasonOf(error) };
    }
  };
  return {
    async check() {
      const now = await read().catch((error: unknown): LockState => ({ state: "unknown", reason: reasonOf(error) }));
      if (last === null || lineOf(last) !== lineOf(now)) options.log(lineOf(now));
      return (last = now);
    },
    last: () => last,
  };
}
