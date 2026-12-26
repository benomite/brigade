// A ticket closed, merged or not, has no use for its worktree, nor for the files beside it: the disk must not grow with the
// kitchen's work (#4658, #6145). A ticket open, unreadable or in the kitchen keeps its own.
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { LEGACY_SUFFIX } from "./code-host/host.ts";
import type { Gestures } from "./kitchen/gestures.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { listRuns } from "./kitchen/runs.ts";
import { attempt } from "./read-json.ts";

const WORKTREE_SWEEP_EVERY_MS = 10 * 60_000;
type Context = { act: Pick<Gestures, "state">; git: Git; clone: string; worktrees: string; runs: string; now: () => number; log: (line: string) => void };

// `<n>` or `<gesture>-<n>` (`gates-`, `review-`…) and the files beside it, never an outside PR's (`…-pr-<n>`); a station's older folders
// end in the legacy suffix (before #6342): they are the ticket's all the same.
const TICKET = new RegExp(`^(?![a-z-]*-pr-\\d)(?:[a-z][a-z-]*-)?(\\d+)(?:${LEGACY_SUFFIX})?(?:\\.tools\\.json|\\.commit|\\.ci)?$`);
export const ticketOfWorktree = (name: string): number | null => Number(TICKET.exec(name)?.[1]) || null;

export function worktreeSweeper({ act, git, clone, worktrees, runs, now, log }: Context) {
  let lastSweep = Number.NEGATIVE_INFINITY;
  return async (openTickets: Set<number>, force = false) => {
    if (!force && now() - lastSweep < WORKTREE_SWEEP_EVERY_MS) return;
    lastSweep = now();
    const busy = listRuns(runs, log).running.map((run) => run.issue);
    let removed = false;
    for (const name of attempt(() => readdirSync(worktrees), [] as string[])) {
      const ticket = ticketOfWorktree(name);
      // A ticket in the open list is open; any other is read, and only a ticket read closed loses its worktree.
      if (ticket === null || busy.includes(ticket) || openTickets.has(ticket)) continue;
      try {
        if ((await act.state(ticket)) !== "closed") continue;
        rmSync(join(worktrees, name), { recursive: true, force: true });
        removed = true;
        log(`worktree ${join(worktrees, name)} removed: its ticket is closed`);
      } catch (error) {
        log(`worktree ${name} could not be removed — ${error}`);
      }
    }
    // A removed folder may have been a worktree of the clone (a proof's base): its entry goes too.
    if (removed) await git(clone, ["worktree", "prune"]);
  };
}
