// The ticket store: where the tickets, their labels and their comments live. The kitchen calls it through `gestures` (code-host),
// beside the code host; only this service knows the providers (`github/`, `gitlab/`). It also files the kitchen's own defects on
// Brigade's repository. The seam: `docs/seams.md`.
export {
  githubTicketStore, // The ticket store of a project whose tickets are GitHub issues.
  readHost, // The open deliveries and the epic branches of a GitHub code host, for a ticket store elsewhere.
} from "./github/github.ts";
export {
  BRIGADE_REPO, // Brigade's own repository, where the kitchen files its defects.
  brigadeRail, // Where the pass files the repair of its own proof folder, without a private project's name.
  fileKitchenDefect, // Files a kitchen defect once: a new ticket, or a comment on the one about the same cause, reopened if closed.
  kitchenDefects, // What the supervisor sees of the defects it filed: the open ones with their fixes, the last closed ones.
  watchReviewImages, // At most every half hour: one defect when most of a project's reviews reach the chef without images.
} from "./github/kitchen-defect.ts";
export {
  gitlabTicketStore, // The ticket store of a project whose tickets are GitLab issues.
} from "./gitlab/gitlab.ts";
export type {
  Ticket, // A ticket in Brigade's words: number, title, body, state, labels, and whether its author is trusted.
  TicketStore, // The ticket store's gestures: read the queue, label, comment, open, close, link.
} from "./store.ts";
