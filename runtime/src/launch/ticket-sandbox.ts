import { realpathSync } from "node:fs";
import type { TicketSandbox } from "../repositories/index.ts";
import { SEATBELT } from "../shared/index.ts";
import { bwrapArgs, hiddenOf, seatbeltArgs, seatbeltRefusal, ticketGit } from "./ticket-git.ts";

export function ticketSandbox(clone: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, seatbelt: string = SEATBELT): TicketSandbox {
  const bin = env.BRIGADE_SANDBOX_BIN ?? "/usr/bin/bwrap", mac = platform === "darwin";
  let refusal: string | null | undefined;
  return {
    write: ticketGit(clone, true, { env, platform, bin: mac ? seatbelt : bin }),
    read: ticketGit(clone, false, { env, platform, bin: mac ? seatbelt : bin }),
    uploadPack: (folder) => {
      if (mac) {
        refusal ??= seatbeltRefusal(seatbelt);
        if (refusal !== null) throw new Error(refusal);
        return [
          seatbelt, ...seatbeltArgs(clone, realpathSync.native(folder), false, hiddenOf(env)), "/usr/bin/env", "-i", `PATH=${env.PATH ?? "/usr/bin:/bin"}`, "LANG=C", "HOME=/nonexistent",
          "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null", "git", "upload-pack",
        ];
      }
        return [
        bin, "--clearenv", "--setenv", "PATH", env.PATH ?? "/usr/bin:/bin", "--setenv", "LANG", "C", "--setenv", "HOME", "/nonexistent",
        "--setenv", "GIT_CONFIG_NOSYSTEM", "1", "--setenv", "GIT_CONFIG_GLOBAL", "/dev/null",
        ...bwrapArgs(clone, realpathSync.native(folder), false, hiddenOf(env)), "git", "upload-pack",
      ];
    },
  };
}
