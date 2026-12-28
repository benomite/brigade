import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { LEGACY_SUFFIX } from "./ticket-repo.ts";
import { type Gestures, listRuns } from "../kitchen/index.ts";
import { type Git, attempt } from "../shared/index.ts";

const WORKTREE_SWEEP_EVERY_MS = 10 * 60_000;
type Context = { act: Pick<Gestures, "state">; git: Git; clone: string; worktrees: string; runs: string; now: () => number; log: (line: string) => void };

const TICKET = new RegExp(`^(?![a-z-]*-pr-\\d)(?:[a-z][a-z-]*-)?(\\d+)(?:${LEGACY_SUFFIX})?(?:\\.tools\\.json|\\.exports\\.sh|\\.commit|\\.ci)?$`);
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
    if (removed) await git(clone, ["worktree", "prune"]);
  };
}
