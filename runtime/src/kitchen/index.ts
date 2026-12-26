// The kitchen: the loop that serves a station's projects. Each turn of a project reads what its finished agents left, reads the
// ticket store and the code host, decides (`decide.ts`, one pure function), then acts: launches the cooks, the pass, the manager
// and the supervisor, merges, counts tries. Its entry point is `main.ts`; the other services are what a turn calls.
export {
  parseAgentActions, // The gestures the manager's or the supervisor's answer asks for (its last ```json block).
  type Applied, // How far an agent's answer was applied: the gestures done, the tickets acted on, the replays of a stopped split.
} from "./agents.ts";
export {
  parkForSupervisor, // Parks a ticket for the supervisor (`parked`), the reason said first on the ticket.
} from "./ask-chef.ts";
export {
  bounded, // Runs a step of the turn with a limit in the station's awake time: one that never answers is left behind, undecided.
} from "./bounded.ts";
export {
  byPriorityThenAge, // Orders tickets by their `prio:` label, then oldest first.
  free, // A ticket in the backlog that no agent holds and nothing waits on: free to move.
  has, // Whether a ticket carries a label.
  isParked, // Whether a ticket waits for someone (`parked`, `parked:<who>`, or an old waiting label).
  priority, // A ticket's priority, from its `prio:` label.
  SILENCE_MS, // How long a red CI waits for a cook's comment before it goes back anyway.
  TRIES_MAX, // The tries a ticket gets before it is parked for the supervisor.
  triesOf, // A ticket's tries so far, from its `try:<n>` label.
  unjudged, // A delivery whose CI has no verdict yet (pending or none): neither judged nor merged.
  type Action, // One gesture the policy decides for a turn (take, judge, split, merge, send back…).
  type Checks, // A delivery's CI verdict: pending, success, failure or none.
  type Issue, // A ticket as the kitchen reads it: number, labels, body, its epic, what was said on it.
  type PullRequest, // A delivery as the kitchen reads it: its ticket, head, checks and mergeability.
} from "./decide.ts";
export {
  parseActions, // The `actions` of the manager's or the supervisor's last ```json block, or null when none parses.
} from "./final-answer.ts";
export type {
  Gestures, // Everything the kitchen does on a project: the ticket store's gestures and the code host's, side by side.
} from "./gestures.ts";
export {
  openKitchen, // A project's kitchen: returns the turn the loop runs for it.
  type KitchenOptions, // What a project's kitchen is opened with: its repository, clone, state, transports, sandbox and agent launcher.
} from "./kitchen.ts";
export {
  projectTurns, // Runs each project's turns on its own, so a slow turn never delays another project's; a stuck one is left behind.
} from "./project-turns.ts";
export {
  listRuns, // The agent runs of a project's state: those still running and those finished, a broken one put away.
  type Launch, // One agent's command line, input, folder and environment, as the relay starts it.
} from "./runs.ts";
export {
  secretsOf, // The kitchen's own secrets found in the environment, to be masked in what it posts.
} from "./secrets.ts";
