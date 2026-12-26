// CI: how the kitchen reads a delivery's and the base's CI, whatever runs it. A red CI goes back to a cook with the whole logs,
// one try per commit, read against the base's own reds; a CI that never starts or never ends is told; a red base is rerun once.
export {
  ciLogFiles, // Writes beside a cook's worktree the whole logs of its red delivery's failed jobs, and says what its prompt tells of them.
  ciLogPaths, // The CI log files beside a worktree, which its cook reads and cannot write.
  ciLogsOf, // The failed jobs of a delivery, with their steps, for the comment that sends it back to a cook.
} from "./ci-logs.ts";
export {
  ciTries, // A red CI counts one try per commit; the same commit delivered again costs none.
} from "./ci-tries.ts";
export {
  mainRerun, // A red base whose runs are over has its failed jobs run again, once per commit.
} from "./main-rerun.ts";
export {
  noCiWatch, // A project whose pull requests have no CI is told once, in one issue that closes itself when it no longer holds.
} from "./no-ci.ts";
export {
  redAgainstBase, // A red CI read against its base's: only the tests the ticket alone fails go back to a cook.
} from "./red-against-base.ts";
export {
  stuckCiWatch, // A CI that stays pending past its limit is told apart from one still running, and said once.
} from "./stuck-ci.ts";
