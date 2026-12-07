// A cook's pull request whose ticket is closed has nothing left to merge (the ticket was closed by hand, or its fix landed on main through another PR),
// yet it stays open, untouched, and keeps 'PRs are waiting and nothing was merged' alive (#5453). The kitchen closes it and deletes its branch.
import type { PullRequest } from "./kitchen/decide.ts";
import type { Gh } from "./kitchen/github.ts";

type Context = { gh: Gh; repo: string; log: (line: string) => void };

export function closedTicketPrs({ gh, repo, log }: Context) {
  return async function closeOrphans(openTickets: Set<number>, prs: PullRequest[], busy: Set<number> = new Set()) {
    for (const pr of prs.filter((one) => !openTickets.has(one.issue) && !busy.has(one.issue))) {
      // A ticket missing from the open list is read: only one read closed loses its pull request.
      const state = (JSON.parse(await gh(["api", `repos/${repo}/issues/${pr.issue}`])) as { state?: string }).state;
      if (state !== "closed") continue;
      await gh(["pr", "close", String(pr.number), "-R", repo, "--delete-branch", "--comment", `Closed by the kitchen: ticket #${pr.issue} is closed, so this pull request has nothing left to merge.`])
        .then(() => log(`PR #${pr.number} closed and its branch deleted: its ticket #${pr.issue} is closed`), (error: Error) => log(`PR #${pr.number} of the closed ticket #${pr.issue} could not be closed — ${error.message}`));
    }
  };
}
