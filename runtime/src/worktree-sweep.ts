// A ticket closed, merged or not, has no use for its worktree, nor for the files beside it: the disk must not grow with the
// kitchen's work (#4658, #6145). A ticket open, unreadable or in the kitchen keeps its own.
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Gestures } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { listRuns } from "./kitchen/runs.ts";
import { attempt } from "./read-json.ts";

const WORKTREE_SWEEP_EVERY_MS = 10 * 60_000;
type Context = { act: Pick<Gestures, "state">; git: Git; clone: string; worktrees: string; runs: string; now: () => number; log: (line: string) => void };

// `<n>-github` or `<gesture>-<n>-github` (`gates-`, `review-`, `base-`…) and the files beside it, never an outside PR's (`…-pr-<n>-github`).
export function ticketOfWorktree(name: string): number | null {
  const number = /^(?![a-z-]*-pr-\d)(?:[a-z][a-z-]*-)?(\d+)-github(?:\.tools\.json|\.commit)?$/.exec(name)?.[1];
  return number === undefined ? null : Number(number);
}

export function worktreeSweeper({ act, git, clone, worktrees, runs, now, log }: Context) {
  let lastSweep = Number.NEGATIVE_INFINITY;
  return async function sweepClosedWorktrees(openTickets: Set<number>, force = false) {
    if (!force && now() - lastSweep < WORKTREE_SWEEP_EVERY_MS) return;
    lastSweep = now();
    const busy = new Set(listRuns(runs).running.flatMap((run) => (run.issue === null ? [] : [run.issue])));
    let removed = false;
    for (const name of attempt(() => readdirSync(worktrees), [] as string[])) {
      const ticket = ticketOfWorktree(name);
      // A ticket in the open list is open; any other is read, and only a ticket read closed loses its worktree.
      if (ticket === null || busy.has(ticket) || openTickets.has(ticket)) continue;
      try {
        if ((await act.state(ticket)) !== "closed") continue;
        rmSync(join(worktrees, name), { recursive: true, force: true });
        removed = true;
        log(`worktree ${join(worktrees, name)} removed: its ticket is closed`);
      } catch (error) {
        log(`worktree ${name} of a closed ticket could not be removed — ${(error as Error).message}`);
      }
    }
    // A removed folder may have been a worktree of the clone (a proof's base): its entry goes too.
    if (removed) await git(clone, ["worktree", "prune"]);
  };
}
