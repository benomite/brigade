// Supervision: what the kitchen watches of itself and of its station, and tells once (to the ticket, the supervisor or the chef)
// instead of failing in silence: a take that fails, a step that keeps failing, a full disk, a station that slept, an update that
// came back.
export {
  diskWatch, // Opens one issue for the whole station when its disk is nearly full, and closes it once space is back.
  stationDisk, // The station's real disk: its free space, and the biggest folders it holds.
  type DiskProbe, // What the disk watch reads of a disk; a test gives its own.
} from "./disk-watch.ts";
export {
  failedReturnTeller, // Tells the kitchen, once, that the station's update brought the previous package back, and why.
} from "./failed-return.ts";
export {
  failingSteps, // A step of the turn that fails the same way for an hour: the supervisor is told, once.
} from "./failing-steps.ts";
export {
  diskGuard, // Runs a take's preparation; on a full disk it reclaims space and retries once, with no try counted.
  isDiskFull, // Whether an error is a full disk (ENOSPC, or git failing to write a ref lock).
} from "./station-disk.ts";
export {
  afterAwake, // Calls back once a delay has passed in the station's awake time.
  awakeSince, // The time since a moment that counts toward a limit: none of a sleep or a lost network.
  station, // The station's pauses: when it last came back from a sleep or a lost network, and whether its network is there.
} from "./station-pause.ts";
export {
  stationSteady, // Whether the supervisor may judge now: not in the quarter of an hour after the station came back from a pause.
} from "./station-steady.ts";
export {
  takeFailures, // A take that fails: said on the ticket with a try counted, and parked for the supervisor after the last.
} from "./take-failure.ts";
export {
  takeStuck, // A take that throws turn after turn: said on the ticket once, so the wait is never silent.
} from "./take-stuck.ts";
