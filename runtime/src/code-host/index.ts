// The code host: where git lives and a delivery is a pull or merge request. The kitchen calls it through `gestures`, beside the
// ticket store; only this service knows the providers (`github/`, `gitlab/`), and it is the only one that calls them. The seam
// and its gestures: `docs/seams.md`.
export {
  deniedOn, // What an agent may never run on a project's code host: the host's own merge commands.
} from "./denied.ts";
export {
  bringBaseIn, // Merges the base into an epic's branch in a throwaway worktree: pushed when clean, else the conflicting files.
} from "./github/branch.ts";
export type {
  Result, // A CI read for one commit: green, red or waiting, with its failed jobs.
} from "./github/ci.ts";
export {
  ghCli, // The `gh` transport, stopped at its time limit so it never freezes the turn.
  type Gh, // A `gh` call: its arguments and input, its output.
} from "./github/gh.ts";
export {
  branchOf, // A ticket's branch: `cook/<n>`.
  cookedIssueOfBranch, // The ticket a cook's branch serves (`cook/<n>`, or its name from before #6342).
  deliveriesOf, // The pull requests of the kitchen's branches, with the verdict of their checks.
  OPEN_PRS_QUERY, // The code host's part of the turn's GraphQL query: the open pull requests with their checks.
  type RawPr, // A pull request as that query returns it.
} from "./github/github.ts";
export type {
  LocalFiles, // The base's workflow files as the station's checkout has them: the last resort when the API cannot list them.
} from "./github/head-runs.ts";
export type {
  Gl, // The GitLab transport: JSON calls, plain text, every page of a list, the signed-in user.
} from "./gitlab/api.ts";
export type {
  CodeHost, // The code host's gestures: deliveries, their CI, merges, branches.
  Run, // One CI run of a commit: its workflow, event, status and conclusion.
} from "./host.ts";
export {
  brigadeLinks, // The links of Brigade's own repository (its rail, its defects and their fixes).
} from "./links.ts";
export type {
  HostReader, // What a ticket store reads of the code host to build its queue: the open deliveries and the epic branches.
} from "./reader.ts";
export {
  gestures, // The kitchen's gestures on the services a project declares, read at each gesture.
  type Declared, // The providers a project declares: its ticket store's and its code host's.
} from "./registry.ts";
