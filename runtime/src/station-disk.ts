// A full station disk (#6143): a take that fails on it is the station's fault, not the ticket's. The kitchen reclaims space itself
// (worktrees of closed tickets, git's loose objects), retries once, and when the disk stays full says so once, as a station alarm.
import { existsSync, statfsSync } from "node:fs";
import { dirname } from "node:path";

export const MIN_FREE_BYTES = 1024 ** 3;
// ENOSPC itself, or git failing to write a ref/lock file, which is how a full disk shows through `git update-ref`.
export const isDiskFull = (error: unknown): boolean => /ENOSPC|no space left on device|update_ref failed|couldn't write .*\.lock/i.test(error instanceof Error ? error.message : String(error));

export const freeBytesAt = (path: string): number => {
  let at = path;
  while (!existsSync(at) && dirname(at) !== at) at = dirname(at);
  try { const stat = statfsSync(at); return stat.bavail * stat.bsize; } catch { return Number.POSITIVE_INFINITY; }
};

export function diskGuard({ reclaim, freeBytes, log }: { reclaim: () => Promise<void>; freeBytes: () => number; log: (line: string) => void }) {
  let alarmed = false;
  // Runs a take's preparation; a full disk is reclaimed and retried once, and never counts as a failed take of the ticket.
  return async function guarded<T>(n: number, run: () => Promise<T>): Promise<T> {
    const reclaiming = async (why: string) => { log(`#${n} the station disk is short of space (${why}): reclaiming it`); try { await reclaim(); } catch (error) { log(`the disk could not be reclaimed — ${(error as Error).message}`); } };
    if (freeBytes() < MIN_FREE_BYTES) await reclaiming(`${Math.floor(freeBytes() / 1024 ** 2)} MiB free`);
    try {
      const done = await run();
      alarmed = false;
      return done;
    } catch (error) {
      if (!isDiskFull(error)) throw error;
      await reclaiming("the take hit a full disk");
      try {
        const done = await run();
        alarmed = false;
        return done;
      } catch (again) {
        if (!isDiskFull(again)) throw again;
        if (!alarmed) log(`STATION ALARM: the station disk is full and nothing more can be reclaimed — takes wait, no ticket is parked for it (${(again as Error).message.split("\n").filter(Boolean).at(-1)})`);
        alarmed = true;
        throw again;
      }
    }
  };
}
