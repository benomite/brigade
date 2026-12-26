// The Max connection: the installer's step that signs the station's account in to Claude's subscription and keeps its token
// in a file only that account reads. Its entry point is `connecter-cli.ts`.
export {
  enProcess as inProcess, // Runs a command for the process launched on its file: its code becomes the process's.
  Sortie as Output, // What a command throws to end with a code (not an error).
  type Appel as Call, // What a command gets: its arguments, environment, and where to say a line.
} from "./appel.ts";
export {
  ConnexionNonFaite as ConnectionNotMade, // The connection failed: the line says why, and what is left to do.
  connecterMax as connectMax, // Signs the station's account in to Max and writes its token file.
  MasqueDuJeton as TokenMask, // Masks the token in a command's output, even cut between two chunks.
  type Lancement as LaunchResult, // What a command of the step returned: its code, its output, whether it stayed silent.
  type ModeDeLancement as LaunchMode, // How a command of the step runs: inherited, shown to the chef masked, or silent.
} from "./connecter.ts";
export {
  SYSTEMD_PATH, // The PATH systemd gives its services: the one of the commands the station runs for it.
} from "./systemd-path.ts";
