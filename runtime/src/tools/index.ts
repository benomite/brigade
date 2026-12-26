// Tools: the project's tools (`.brigade/tools.json`), which a cook calls by name (`node runtime/src/tools/ask.ts <tool>`) and the
// kitchen runs outside the cook's sandbox, with their secret; and whether this station can run the tools a ticket needs.
export {
  serveTools, // Answers the tool requests of every worktree of a project, until stopped.
} from "./serve.ts";
export {
  answersOf, // Where the kitchen puts the answers to a worktree's requests: beside it, out of the cook's writing reach.
} from "./spool.ts";
export {
  capabilitiesOf, // The capabilities this station provides (`BRIGADE_STATION_PROVIDES`).
  checkTool, // Whether this station can run a tool, and the message the ticket and the cook get when it cannot.
  declaredTools, // The tools the base declares, read on `origin/<base>`.
  secretNames, // The names of the secrets a file holds a value for; the values are never kept.
  toolsGate, // Before a take: the ticket's tools this station lacks, said once on the ticket.
  toolsHelp, // What a cook's prompt says of the tools its ticket uses, and how to call them.
  toolsOf, // The tools a ticket names (`Tools: a, b` in its body).
  type StationTools, // What a station can run: its name, capabilities and secret names.
} from "./ticket-tools.ts";
