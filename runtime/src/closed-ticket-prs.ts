// A cook's pull request whose ticket is closed has nothing left to merge (the ticket was closed by hand, or its fix landed on main through another PR),
// yet it stays open, untouched, and keeps 'PRs are waiting and nothing was merged' alive. The kitchen closes it and deletes its branch.
import type { PullRequest } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export function closedTicketPrs({ act, log }: { act: Pick<Gestures, "state" | "closePr">; log: (line: string) => void }) {
  return async function closeOrphans(openTickets: Set<number>, prs: PullRequest[], busy: Set<number> = new Set()) {
    for (const pr of prs.filter((one) => !openTickets.has(one.issue) && !busy.has(one.issue))) {
      // A ticket missing from the open list is read: only one read closed loses its pull request.
      if ((await act.state(pr.issue)) !== "closed") continue;
      await act.closePr(pr.number, `Closed by the kitchen: ticket #${pr.issue} is closed, so this pull request has nothing left to merge.`)
        .then(() => log(`PR #${pr.number} closed and its branch deleted: its ticket #${pr.issue} is closed`), (error: Error) => log(`PR #${pr.number} of the closed ticket #${pr.issue} could not be closed — ${error.message}`));
    }
  };
}
