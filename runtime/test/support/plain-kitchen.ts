// The kitchen of the tests, with a plain git where the station runs the agents' sandbox (#5218): the sandbox is `bwrap`, which
// the tests of other platforms lack, and `ticket-git.test.ts` proves it. Every test of the kitchen opens it through here.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { openKitchen as open, type KitchenOptions } from "../../src/kitchen/kitchen.ts";
import type { TicketSandbox } from "../../src/repositories/ticket-cook.ts";
import type { Git } from "../../src/shared/worktree-git.ts";
import { ENV_GIT } from "../outils.ts";

export const plainGit: Git = async (cwd, args, input) => {
  const child = promisify(execFile)("git", ["-C", cwd, ...args], { env: ENV_GIT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  void input;
  return (await child).stdout;
};
export const plainSandbox: TicketSandbox = { write: plainGit, read: plainGit, uploadPack: () => ["git", "upload-pack"] };

// A station disk with room to spare: the host's own, nearly full or not, never opens a disk alert in a test (#6145).
export const ROOMY = { space: () => ({ free: 100 * 2 ** 30, total: 145 * 2 ** 30 }), biggest: async () => "" };
export const openKitchen = (options: Omit<KitchenOptions, "sandbox"> & { sandbox?: TicketSandbox }) => open({ sandbox: plainSandbox, disk: ROOMY, scenarios: false, ...options });
