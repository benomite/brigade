// Launch: how the kitchen launches what runs for a project inside the agents' enclosure (`bac-a-sable/`): an agent, through the
// engine; a proof tool; the git steps in a ticket's own repository. Without an enclosure, nothing is launched.
export {
  launcherOf, // A project's agent launcher, or why it launches none (no sandbox, a bad configuration).
} from "./kitchen-launch.ts";
export {
  projectHosts, // A project's network allowlist as its base branch declares it; a read stopped at its limit fails the turn.
} from "./kitchen-sandbox.ts";
export {
  proofRun, // Runs a proof tool in a folder, in the agents' enclosure, with the hosts of that tool only.
} from "./proof-run.ts";
export {
  ticketSandbox, // The sandboxed git of a ticket's repository: write there, read only, and serve it to the clone.
} from "./ticket-sandbox.ts";
