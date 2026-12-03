// The sandbox of a ticket repository's git (#5218): the runners of `ticket-git.ts`, and the `upload-pack` the clone's fetch
// reads a ticket repository through (`ticket-fetch.ts`), in the same enclosure, read-only, with no network.
import { realpathSync } from "node:fs";
import type { TicketSandbox } from "../ticket-cook.ts";
import { bwrapArgs, ticketGit } from "./ticket-git.ts";

export function ticketSandbox(clone: string, env: NodeJS.ProcessEnv = process.env): TicketSandbox {
  const bin = env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap";
  return {
    write: ticketGit(clone, true, { env }),
    read: ticketGit(clone, false, { env }),
    // Nothing of the kitchen's environment goes in: only what git needs to find its programs.
    uploadPack: (folder) => [
      bin, "--clearenv", "--setenv", "PATH", env.PATH ?? "/usr/bin:/bin", "--setenv", "LANG", "C", "--setenv", "HOME", "/nonexistent",
      "--setenv", "GIT_CONFIG_NOSYSTEM", "1", "--setenv", "GIT_CONFIG_GLOBAL", "/dev/null",
      ...bwrapArgs(clone, realpathSync.native(folder), false), "git", "upload-pack",
    ],
  };
}
