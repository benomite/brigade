// A full station disk (#6143): a take that fails on it is the station's fault, not the ticket's. The kitchen reclaims space itself
// (worktrees of closed tickets, git's loose objects), retries once, and when the disk stays full says so once, as a station alarm.
import { statfsSync } from "node:fs";

const MIN_FREE_BYTES = 1024 ** 3;
// ENOSPC itself, or git failing to write a ref/lock file, which is how a full disk shows through `git update-ref`.
export const isDiskFull = (error: unknown): boolean => /ENOSPC|no space left on device|update_ref failed|couldn't write .*\.lock/i.test(error instanceof Error ? error.message : String(error));

const freeBytesAt = (path: string): number => {
  try { const { bavail, bsize } = statfsSync(path); return bavail * bsize; } catch { return Number.POSITIVE_INFINITY; }
};

// Runs a take's preparation; a full disk is reclaimed and retried once, and never counts as a failed take of the ticket.
export function diskGuard(worktrees: string, sweep: () => Promise<unknown>, git: (args: string[]) => Promise<unknown>, log: (line: string) => void) {
  let alarmed = false;
  const reclaiming = async (why: string) => { log(`the station disk is short of space (${why}): reclaiming it`); await sweep(); await git(["worktree", "prune"]); await git(["gc", "--prune=now", "--quiet"]); };
  return async function guarded<T>(run: () => Promise<T>): Promise<T> {
    if (freeBytesAt(worktrees) < MIN_FREE_BYTES) await reclaiming("under 1 GiB free").catch(() => {});
    for (let retry = false; ; retry = true) {
      try { const done = await run(); alarmed = false; return done; } catch (error) {
        if (!isDiskFull(error)) throw error;
        if (!retry) { await reclaiming("the take hit a full disk").catch(() => {}); continue; }
        if (!alarmed) log(`STATION ALARM: the station disk is full and nothing more can be reclaimed — takes wait, no ticket is parked for it (${(error as Error).message.split("\n").filter(Boolean).at(-1)})`);
        alarmed = true;
        throw error;
      }
    }
  };
}
