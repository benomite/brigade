import type { PullRequest, Gestures } from "../kitchen/index.ts";

export function closedTicketPrs({ act, log }: { act: Pick<Gestures, "state" | "closePr">; log: (line: string) => void }) {
  return async function closeOrphans(openTickets: Set<number>, prs: PullRequest[], busy: Set<number> = new Set()) {
    for (const pr of prs.filter((one) => !openTickets.has(one.issue) && !busy.has(one.issue))) {
      if ((await act.state(pr.issue)) !== "closed") continue;
      await act.closePr(pr.number, `Closed by the kitchen: ticket #${pr.issue} is closed, so this pull request has nothing left to merge.`)
        .then(() => log(`PR #${pr.number} closed and its branch deleted: its ticket #${pr.issue} is closed`), (error: Error) => log(`PR #${pr.number} of the closed ticket #${pr.issue} could not be closed — ${error.message}`));
    }
  };
}
