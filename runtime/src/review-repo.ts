// The repository a pass judges in (design "One repository per ticket"): made fresh, with `ticket-repo.ts`, at exactly the commit
// judged (the pushed branch, whatever the cook's folder holds), in a folder of its own never the cook's, mounted read-only for the
// pass, and removed when the review ends. The kitchen's merge of the base before a red CI is read again goes in a worktree of the
// clone no agent ever runs in.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "./shared/sans-invite.ts";
import { LEGACY_SUFFIX } from "./code-host/host.ts";
import { createTicketRepo } from "./ticket-repo.ts";
import { gitLimits, strict, type Git } from "./worktree-git.ts";

// Git in a folder just made, where no agent has been: no system or user configuration, no hook, no file watcher, no submodule
// (the kitchen's `gitCli` only runs in the clone's worktrees).
const fresh: Git = async (cwd, args) => (await promisify(execFile)("git", ["-C", cwd, ...args], {
  env: strict({ PATH: process.env.PATH, LANG: "C", HOME: "/nonexistent", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0" }), timeout: gitLimits().local,
})).stdout;

export function reviewRepos({ git, clone, worktrees, headOf }: { git: Git; clone: string; worktrees: string; headOf?: (folder: string) => Promise<string> }) {
  const folderOf = (issue: number) => join(worktrees, `review-${issue}`);
  // The base folder the proofs of the project are drawn in, one for all its tickets (#6259): made again when the base moves, never removed with a review.
  const kitchen = join(worktrees, "base"), legacyKitchen = join(worktrees, `base${LEGACY_SUFFIX}`); // a station updated from before #6342 has the second
  const remove = (folder: string) => rmSync(folder, { recursive: true, force: true });
  // The commit a review folder was made at, kept beside it (the kitchen's git never runs in it).
  const commitFile = (folder: string) => `${folder}.commit`;
  return {
    // A new repository at the commit `origin/<branch>` names now, its folder emptied first. Returns the folder.
    async open(issue: number, branch: string): Promise<string> {
      await git(clone, ["fetch", "--quiet", "--prune", "origin"]);
      const commit = (await git(clone, ["rev-parse", "--verify", `refs/remotes/origin/${branch}^{commit}`])).trim(), folder = folderOf(issue);
      remove(folder);
      mkdirSync(folder, { recursive: true });
      try {
        await createTicketRepo((cwd, args) => (cwd === folder ? fresh(cwd, args) : git(cwd, args)), fresh, clone, folder, branch, commit);
        writeFileSync(commitFile(folder), commit);
      } catch (error) {
        remove(folder);
        remove(commitFile(folder));
        throw error;
      }
      return folder;
    },
    // The commit judged in `folder`: the one its review repository was made at. Any other folder (a cook's) is a worktree: git reads its head.
    async head(folder: string): Promise<string> {
      try { return readFileSync(commitFile(folder), "utf8").trim(); } catch { return (await (headOf ?? ((dir) => git(dir, ["rev-parse", "HEAD"])))(folder)).trim(); }
    },
    // Removes a review folder when the run ended in one (#6145); any other folder (a cook's) is left alone.
    close(folder: string): void {
      const issue = new RegExp(`^review-(\\d+)(?:${LEGACY_SUFFIX})?$`).exec(relative(worktrees, resolve(folder)))?.[1];
      if (dirname(resolve(folder)) === resolve(worktrees) && issue !== undefined) for (const one of [folder, commitFile(folder)]) remove(one);
    },
    // The kitchen's own folder on `origin/<branch>`, a detached worktree of the clone.
    async kitchenFolder(branch: string): Promise<string> {
      remove(kitchen), remove(legacyKitchen);
      await git(clone, ["worktree", "prune"]);
      await git(clone, ["worktree", "add", "--quiet", "--detach", kitchen, `refs/remotes/origin/${branch}`]);
      return kitchen;
    },
  };
}
