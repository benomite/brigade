// The kitchen of the tests, with a plain git where the station runs the agents' sandbox (#5218): the sandbox is `bwrap`, which
// the tests of other platforms lack, and `ticket-git.test.ts` proves it. Every test of the kitchen opens it through here.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { openKitchen as open, type KitchenOptions } from "../../src/kitchen/kitchen.ts";
import type { TicketSandbox } from "../../src/ticket-cook.ts";
import type { Git } from "../../src/worktree-git.ts";
import { ENV_GIT } from "../outils.ts";

export const plainGit: Git = async (cwd, args, input) => {
  const child = promisify(execFile)("git", ["-C", cwd, ...args], { env: ENV_GIT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  void input;
  return (await child).stdout;
};
export const plainSandbox: TicketSandbox = { write: plainGit, read: plainGit, uploadPack: () => ["git", "upload-pack"] };

export const openKitchen = (options: Omit<KitchenOptions, "sandbox"> & { sandbox?: TicketSandbox }) => open({ sandbox: plainSandbox, ...options });
