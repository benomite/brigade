// Lock: one station per project. Each station has its own ID, and a project's lock (`refs/brigade/station` on its remote) names
// the station that serves it. A risk zone.
export {
  projectLock, // What this station knows of a project's lock: held, elsewhere, stopped or unknown, logged when it changes.
  type LockState, // A project's lock as this station sees it; the reason of `unknown` goes to the log only.
} from "./project-lock.ts";
export {
  stationId, // The station's own random ID, created once and whole, kept across restarts, new on a copied folder.
} from "./station-id.ts";
