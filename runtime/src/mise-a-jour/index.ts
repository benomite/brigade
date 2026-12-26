// The station's update: every ten minutes (`brigade-station-mise-a-jour.timer`), the latest release is installed and kept only
// when the kitchen says it is in service on it; else the previous package comes back. The kitchen's side: `en-service`.
export {
  decrireEtatMiseAJour as describeUpdateState, // The update's state, in lines, for the `etat` command.
  direIssue as sayOutcome, // What an update gave, in one line.
} from "./dire.ts";
export {
  annoncerEnService as announceInService, // The kitchen says it is in service (version, pid, projects, locks), again when that changes.
  versionDuRuntime as runtimeVersion, // The version of the runtime that runs: the package's, else the repository's.
} from "./en-service.ts";
export {
  lireEtatMiseAJour as readUpdateState, // The update's state file, or null.
} from "./etat.ts";
export {
  GARDE_MS as GUARD_MS, // How long a new version has to be in service before it is kept.
  passer as runUpdate, // One pass of the update: install the latest release, keep it or bring the previous one back.
} from "./mettre-a-jour.ts";
export {
  publications, // Where the releases are read: a GitHub repository or a folder.
} from "./publications.ts";
export {
  systemeDeLaMachine as machineSystem, // The machine as the update touches it: dpkg, apt and systemd, never through a shell.
} from "./systeme.ts";
