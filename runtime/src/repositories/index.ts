// Repositories: a ticket's own repository, from its take to its delivery and its sweep. Each ticket has a repository of its own
// beside the clone; the kitchen's git runs in the clone only, every step in a ticket's folder goes through the agents' sandbox.
export {
  closedTicketPrs, // Closes a cook's pull request whose ticket is closed, and deletes its branch.
} from "./closed-ticket-prs.ts";
export {
  closeDelivered, // Closes a delivered ticket itself when its tickets and its code live with different providers.
} from "./delivery-closing.ts";
export {
  keptDeliveries, // A delivery the kitchen could not publish is kept on disk; only the step that failed is retried.
} from "./kept-deliveries.ts";
export {
  mergedTicketSweep, // Closes a ticket whose pull request was merged but stayed open with `in-pass` or `taken`.
} from "./merged-ticket-sweep.ts";
export {
  refreshClone, // Puts the clone's files on the base before the supervisor reads them.
} from "./refresh-clone.ts";
export {
  unnamedRemovedAgents, // The kitchen agents a delivery removes without naming them in its description.
} from "./removed-agents.ts";
export {
  reviewRepos, // The repository a pass judges in: made fresh at exactly the commit judged, never the cook's folder.
} from "./review-repo.ts";
export {
  ticketCooks, // A cook's ticket repository: its take, what comes out of it, and its removal.
  type TicketSandbox, // The sandboxed git that runs in a ticket's folder: writing there, reading only, and serving it to the clone.
} from "./ticket-cook.ts";
export {
  moveAtStart, // At the station's start, moves the tickets still in worktrees of the clone to repositories of their own.
} from "./ticket-move.ts";
export {
  worktreeSweeper, // Every ten minutes, removes the folders of closed tickets and the files beside them.
} from "./worktree-sweep.ts";
