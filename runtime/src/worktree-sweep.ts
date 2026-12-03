// A ticket closed, merged or not, has no use for its worktree: the disk must not grow with the kitchen's work (#4658).
import type { Gh } from "./kitchen/github.ts";
import type { Git } from "./kitchen/kitchen.ts";
import { listRuns } from "./kitchen/runs.ts";
import { removeWorktreesOfClosedTickets } from "./station/closed-worktrees.ts";

const WORKTREE_SWEEP_EVERY_MS = 10 * 60_000;
type Context = { gh: Gh; git: Git; repo: string; clone: string; worktrees: string; runs: string; now: () => number; log: (line: string) => void };

export function worktreeSweeper({ gh, git, repo, clone, worktrees, runs, now, log }: Context) {
  let lastSweep = Number.NEGATIVE_INFINITY;
  return async function sweepClosedWorktrees(openTickets: Set<number>) {
    if (now() - lastSweep < WORKTREE_SWEEP_EVERY_MS) return;
    lastSweep = now();
    const busy = new Set(listRuns(runs).running.flatMap((run) => (run.issue === null ? [] : [run.issue])));
    const removed = await removeWorktreesOfClosedTickets({
      dossier: worktrees,
      // A ticket in the open list is open; any other is read, and only a ticket read closed loses its worktree.
      ferme: async (ticket) => !openTickets.has(ticket) && (JSON.parse(await gh(["api", `repos/${repo}/issues/${ticket}`])) as { state?: string }).state === "closed",
      enCuisine: (ticket) => busy.has(ticket) || openTickets.has(ticket),
      avertir: log,
    });
    // A removed folder may have been a worktree of the clone: its entry goes too.
    if (removed.length > 0) await git(clone, ["worktree", "prune"]);
    for (const path of removed) log(`worktree ${path} removed: its ticket is closed`);
  };
}
