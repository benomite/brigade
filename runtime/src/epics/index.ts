// Epics: a ticket the manager splits becomes an epic with its own branch `epic/<n>`; its children are cooked, judged and merged
// there, the branch follows the base, a red branch opens a repair child, and a finished epic gets its final pull request.
export {
  keepEpicBranchesGreen, // A red epic branch opens one repair child at `prio:0`; a green base is merged in once.
  repairTitle, // The title of an epic branch's repair ticket.
} from "./epic-ci.ts";
export {
  epicInTheWay, // The epic of the same group that holds the place a ticket needs and crosses its file zones, if any.
  epicPlaces, // The places epics hold: one at a time per file zone, plus one `prio:0` epic.
  zonesOf, // The file zones an epic declares (`Zones: a/, b/`), or undefined when it declares none.
} from "./epic-places.ts";
export {
  syncEpicBranches, // An open epic's branch takes the base in, at most once an hour, while the base is green.
} from "./epic-sync.ts";
export {
  backToThePass, // An epic unparked with its pull request still open goes back to the pass, its tries from zero.
  baseOf, // The branch a ticket's delivery goes to: its epic's branch, or the base.
  closeFinishedEpics, // Closes an epic once every child is closed and its final pull request is merged.
  closeMergedChild, // Closes a child merged into its epic's branch (`Closes #N` acts on the default branch only).
  epicBranch, // The branch of an epic: `epic/<n>`.
  epicChildOfAction, // Opens a child on an epic for what its final pull request needs, and counts it as one of its tries.
  epicTries, // How an epic's final pull request counts its tries: its branch's head and its comments.
  freeRed, // What the kitchen says when an approved epic's CI turns red: back to the pass, no try counted.
  keepEpicLabels, // An open issue whose branch `epic/<n>` exists is an epic: a lost `epic` label is put back.
  openEpicChild, // Opens a child ticket on an epic, at the epic's priority.
  openFinishedEpics, // An epic with no open child gets the base merged in, then its final pull request.
  userChangesInBody, // Writes the cook's "What changes for the user" into the epic's pull request description.
} from "./epics.ts";
export {
  applyManagerEnd, // Applies a finished manager run, and replays a split it stopped partway.
  replayStoppedSplit, // A split stopped partway is finished at the next turns, a few times; then its ticket waits for the supervisor.
} from "./split-replay.ts";
export {
  split, // Opens the tickets of the manager's split, in its order, and returns their numbers.
  SplitStopped, // A split that could not be finished: nothing is lost, the kitchen replays it.
} from "./split.ts";
